<?php

use App\Models\CheckHistory;
use App\Models\SourceLookup;
use App\Models\User;
use App\Services\Bibliography\BibtexPatcher;
use App\Services\Bibliography\SourceVerificationService;
use App\Services\Bibtex\Parser;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Http;

function correctionHistory(): CheckHistory
{
    $content = "% Original comment\n@book{cap,\n  title = {Красная {кепка}},\n  year = {2019},\n  note = {Keep, {nested} text}\n}\n\n@article{other, title = {Unchanged}}\n";
    $candidates = [];
    foreach (['Красная шапочка', 'Другая шапочка'] as $index => $title) {
        $candidates[] = ['provider' => 'crossref', 'similarity' => $index === 0 ? 90 : 70,
            'data' => ['id' => '10.1234/'.($index + 1), 'title' => $title, 'year' => 2020,
                'url' => 'https://doi.org/10.1234/'.($index + 1), 'provenance' => ['fetched_at' => '2026-11-12T09:00:00Z']]];
    }

    return CheckHistory::create(['user_id' => auth()->id(), 'filename' => 'created_file.bib', 'content' => $content,
        'analysis_data' => ['entries' => ['cap' => ['type' => 'book', 'fields' => ['title' => 'Красная {кепка}', 'year' => '2019'],
            'api_check' => ['status' => 'partial_match', 'candidates' => $candidates]]]]]);
}

test('candidate selection, field decisions, downloads and undo persist without changing the original', function () {
    $this->actingAs(User::factory()->create());
    $history = correctionHistory();
    $url = "/check-history/{$history->id}/corrections";
    $this->getJson($url)->assertOk()->assertJsonPath('data.entries.cap.0.similarity', 90)->assertJsonPath('data.entries.cap.1.similarity', 70);
    $this->postJson($url, ['revision' => 0, 'action' => 'select', 'entry' => 'cap', 'candidate' => 0])->assertOk();
    $this->postJson($url, ['revision' => 1, 'action' => 'accept', 'entry' => 'cap', 'field' => 'title'])->assertOk();
    $edited = str_replace('Красная {кепка}', 'Красная шапочка', $history->content);
    expect($history->fresh()->content)->toBe($history->content)->and($history->fresh()->edited_content)->toBe($edited);
    $this->postJson($url, ['revision' => 2, 'action' => 'reject', 'entry' => 'cap', 'field' => 'year'])->assertOk();
    $this->getJson($url)->assertJsonPath('data.decisions.cap.fields.title.provider', 'crossref')
        ->assertJsonPath('data.decisions.cap.fields.title.source_id', '10.1234/1')->assertJsonPath('data.decisions.cap.fields.year.status', 'rejected');
    expect($this->get("/check-history/{$history->id}/download/original")->assertDownload('created_file_original.bib')->streamedContent())->toBe($history->content);
    expect($this->get("/check-history/{$history->id}/download/edited")->assertDownload('created_file_edited.bib')->streamedContent())->toBe($edited);
    $json = $this->get("/check-history/{$history->id}/provenance")->assertDownload('bibliography_provenance.json')->streamedContent();
    expect(json_decode($json, true)['decisions']['cap']['fields']['title']['source_url'])->toBe('https://doi.org/10.1234/1');
    $this->postJson($url, ['revision' => 3, 'action' => 'undo', 'entry' => 'cap', 'field' => 'title'])->assertOk()->assertJsonPath('data.edited', $history->content);
});

test('external suggestions must pass the same field rules as the editor', function () {
    $this->actingAs(User::factory()->create());
    $history = correctionHistory();
    $analysis = $history->analysis_data;
    $analysis['entries']['cap']['api_check']['candidates'][0]['data'] += [
        'volume' => 'IV',
        'doi' => 'not-a-doi',
        'pages' => 'S1--S3',
        'issue' => 'S2',
    ];
    $history->update(['analysis_data' => $analysis]);

    $response = $this->getJson("/check-history/{$history->id}/corrections")->assertOk()
        ->assertJsonPath('data.entries.cap.0.suggestions.pages.after', 'S1--S3')
        ->assertJsonPath('data.entries.cap.0.suggestions.number.after', 'S2');
    $suggestions = $response->json('data.entries.cap.0.suggestions');
    expect($suggestions)->not->toHaveKey('volume')->not->toHaveKey('doi');
});

test('switching candidates and resetting roll back accepted changes and stale revisions fail', function () {
    $this->actingAs(User::factory()->create());
    $history = correctionHistory();
    $url = "/check-history/{$history->id}/corrections";
    $this->postJson($url, ['revision' => 0, 'action' => 'select', 'entry' => 'cap', 'candidate' => 0])->assertOk();
    $this->postJson($url, ['revision' => 1, 'action' => 'accept', 'entry' => 'cap', 'field' => 'title'])->assertOk();
    $this->postJson($url, ['revision' => 1, 'action' => 'reset'])->assertStatus(409);
    $this->postJson($url, ['revision' => 2, 'action' => 'select', 'entry' => 'cap', 'candidate' => 1])->assertOk()->assertJsonPath('data.edited', $history->content);
    $this->postJson($url, ['revision' => 3, 'action' => 'accept', 'entry' => 'cap', 'field' => 'title'])->assertOk();
    expect($history->fresh()->edited_content)->toContain('Другая шапочка');
    $this->postJson($url, ['revision' => 4, 'action' => 'reset'])->assertOk()->assertJsonPath('data.edited', $history->content);
});

test('corrections validate candidates and fields and cannot access another users files', function () {
    $this->actingAs(User::factory()->create());
    $history = correctionHistory();
    $url = "/check-history/{$history->id}/corrections";
    $this->postJson($url, ['revision' => 0, 'action' => 'accept', 'entry' => 'cap', 'candidate' => 0, 'field' => 'title'])->assertUnprocessable();
    $this->postJson($url, ['revision' => 0, 'action' => 'select', 'entry' => 'cap', 'candidate' => 4])->assertUnprocessable();
    $this->postJson($url, ['revision' => 0, 'action' => 'select', 'entry' => 'cap', 'candidate' => 0])->assertOk();
    $this->postJson($url, ['revision' => 1, 'action' => 'accept', 'entry' => 'cap', 'field' => 'note', 'after' => 'forged'])->assertUnprocessable();
    $this->actingAs(User::factory()->create());
    $this->getJson($url)->assertNotFound();
    $this->postJson($url, ['revision' => 1, 'action' => 'reset'])->assertNotFound();
    $this->get("/check-history/{$history->id}/download/original")->assertNotFound();
    $this->get("/check-history/{$history->id}/provenance")->assertNotFound();
});

test('bibtex patching preserves macros comments and other records and supports adding fields', function () {
    $input = "% Comment\n@string{pub = {Example}}\n@article{key,\n % title comment\n TITLE = \"A, title\",\n publisher = pub # { Press},\n note = {A {nested} note}\n}\n@book{other, title = {Other}}";
    $patcher = app(BibtexPatcher::class);
    $changed = $patcher->replace($input, 'key', 'title', 'New title');
    expect($changed)->toBe(str_replace('"A, title"', '{New title}', $input));
    $withYear = $patcher->replace($changed, 'key', 'year', '2024');
    expect($withYear)->toContain('year = {2024},')->toContain('publisher = pub # { Press}')->toContain('@book{other, title = {Other}}');
});

test('persistent source library survives cache clearing and recomputes comparison without network calls', function () {
    Cache::flush();
    Http::preventStrayRequests();
    config(['bibliography.providers.crossref.interval' => 0]);
    $work = json_decode(file_get_contents(base_path('tests/Fixtures/bibliography/crossref-search.json')), true)['message']['items'][0];
    Http::fake(['api.crossref.org/works/*' => Http::response(['message' => $work])]);
    $fields = ['doi' => '10.1234/example', 'title' => 'Example Article', 'author' => 'Smith, John', 'year' => '2020'];
    $service = app(SourceVerificationService::class);
    expect($service->verify($fields)['status'])->toBe('verified');
    $this->assertDatabaseCount('source_lookups', 1);
    Cache::flush();
    $fields['year'] = '2018';
    $result = $service->verify($fields, 'article', false, 0);
    expect($result['status'])->toBe('mismatch')->and($result['http_requests'])->toBe(0)->and($result['provider_checks'][0]['cached'])->toBeTrue();
    Http::assertSentCount(1);
});

test('expired library records are refreshed and provider failures are not stored as sources', function () {
    Cache::flush();
    Http::preventStrayRequests();
    config(['bibliography.providers.crossref.interval' => 0]);
    $work = json_decode(file_get_contents(base_path('tests/Fixtures/bibliography/crossref-search.json')), true)['message']['items'][0];
    Http::fake(['api.crossref.org/works/*' => Http::sequence()->push(['message' => $work])->push(['message' => $work])->push([], 503)]);
    $fields = ['doi' => '10.1234/example', 'title' => 'Example Article', 'author' => 'Smith, John', 'year' => '2020'];
    app(SourceVerificationService::class)->verify($fields);
    SourceLookup::query()->update(['expires_at' => now()->subSecond()]);
    Cache::flush();
    app(SourceVerificationService::class)->verify($fields);
    Http::assertSentCount(2);
    $this->assertDatabaseCount('source_lookups', 1);
    expect(SourceLookup::first()->expires_at->isFuture())->toBeTrue();
    Cache::flush();
    config(['bibliography.providers.datacite.enabled' => false, 'bibliography.providers.dblp.enabled' => false, 'services.openalex.key' => null]);
    $fields['doi'] = '10.1234/unavailable';
    expect(app(SourceVerificationService::class)->verify($fields)['status'])->toBe('incomplete');
    $this->assertDatabaseCount('source_lookups', 1);
});

test('patching keeps trailing comments and prevents external data from breaking bibtex structure', function () {
    $patcher = app(BibtexPatcher::class);
    $input = "@book{key, title = {Old} % keep this comment\n, year = 2020}\n@book{other, title = {Other}}";
    expect($patcher->replace($input, 'key', 'title', 'New'))->toBe(str_replace('{Old}', '{New}', $input));
    $changed = $patcher->replace($input, 'key', 'title', 'Bad } , injected = {x} \\');
    $parsed = app(Parser::class)->parse($changed);
    expect($parsed['entries'])->toHaveCount(2)
        ->and(array_key_exists('injected', $parsed['entries'][0]->fields))->toBeFalse()
        ->and($parsed['entries'][1]->fields['title'])->toBe('Other');
});
