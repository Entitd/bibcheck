<?php

use App\Models\BibtexField;
use App\Models\BibtexTypeEntry;
use App\Models\CourseRequirement;
use App\Models\User;
use Illuminate\Support\Facades\Http;

function validArticleBib(): string
{
    return <<<'BIB'
@article{smith2020,
  author = {Smith, John},
  title = {Example Article},
  journal = {Journal of Examples},
  year = {2020},
  pages = {1-10},
  volume = {1},
  number = {2},
  hyphenation = {english},
  langid = {english}
}
BIB;
}

test('it checks bibtex content against gost rules', function () {
    $response = $this->postJson('/api/bib/check-gost', [
        'text' => validArticleBib(),
    ]);

    $response
        ->assertOk()
        ->assertJsonPath('data.aggregated_metrics.totalQuantity', 1)
        ->assertJsonPath('data.entries.smith2020.type', 'article')
        ->assertJsonPath('data.entries.smith2020.line', 1)
        ->assertJsonCount(0, 'data.errors');
});

test('it validates that either text or file is provided', function () {
    $response = $this->postJson('/api/bib/check-gost');

    $response
        ->assertStatus(422)
        ->assertJsonStructure([
            'message',
            'errors',
        ]);
});

test('gost checks use the required fields saved by an administrator', function () {
    $type = BibtexTypeEntry::create(['name_type_entry' => 'book']);
    $field = BibtexField::create(['name_field' => 'isbn']);
    $user = User::factory()->create();

    $this->actingAs($user)->put(route('admin.bibtex.update', $type), [
        'field_ids' => [$field->id],
    ])->assertForbidden();

    $admin = User::factory()->create(['role' => 'admin']);
    $this->actingAs($admin)->put(route('admin.bibtex.update', $type), [
        'field_ids' => [$field->id],
    ])->assertRedirect()->assertSessionHasNoErrors();

    $this->postJson('/api/bib/check-gost', [
        'text' => "@book{example,\n  langid = {russian}\n}",
    ])->assertOk()
        ->assertJsonCount(1, 'data.errors')
        ->assertJsonPath('data.errors.0.message', "У '@book' отсутствует обязательное поле 'isbn'.");

    $this->actingAs($admin)->put(route('admin.bibtex.update', $type), [
        'field_ids' => [],
    ])->assertRedirect()->assertSessionHasNoErrors();

    $this->postJson('/api/bib/check-gost', [
        'text' => "@book{example,\n  langid = {russian}\n}",
    ])->assertOk()->assertJsonCount(0, 'data.errors');
});

test('volume accepts only digits and reports its line in invalid entries', function (string $volume, bool $valid) {
    $text = str_replace('volume = {1}', 'volume = {'.$volume.'}', validArticleBib());

    $response = $this->postJson('/api/bib/check-gost', ['text' => $text])->assertOk();
    $errors = collect($response->json('data.errors'))
        ->filter(fn ($error) => str_contains($error['message'], '«Том» (volume)'))
        ->values();

    expect($errors)->toHaveCount($valid ? 0 : 1);
    if (! $valid) {
        expect($errors[0])->toMatchArray(['severity' => 'error', 'line' => 7]);
    }
})->with([
    ['0042', true],
    ['IV', false],
    ['1-2', false],
    ['2.5', false],
    ['', false],
]);

test('bibliography fields validate formats without rejecting legitimate text', function (string $field, string $value, bool $valid) {
    $text = "@misc{example,\n  $field = {{$value}}\n}";
    $response = $this->postJson('/api/bib/check-gost', ['text' => $text])->assertOk();
    $formatErrors = collect($response->json('data.errors'))->where('line', 2)->where('severity', 'error');

    expect($formatErrors)->toHaveCount($valid ? 0 : 1);
})->with([
    ['year', '2024', true],
    ['year', 'twenty', false],
    ['month', 'jan', true],
    ['month', '13', false],
    ['date', '2024-06/2024-07', true],
    ['date', '2024-02-29', true],
    ['date', '2023-02-29', false],
    ['urldate', '2024-06', false],
    ['urldate', '2024-06-11', true],
    ['pagetotal', '256', true],
    ['pagetotal', '0', false],
    ['pages', 'S1–S5, xii, e123', true],
    ['pages', 'first to last', false],
    ['url', 'https://пример.рф:443/статья?q=1', true],
    ['url', 'https://', false],
    ['doi', 'https://doi.org/10.1000/example', true],
    ['doi', '10.1000', false],
    ['isbn', '978-0-14-032872-1', true],
    ['isbn', '978-0-14-032872-2', false],
    ['issn', '2049-3630', true],
    ['issn', '2049-3631', false],
    ['number', 'S1', true],
    ['author', '{Research and Development Group}', true],
    ['title', 'Модели {LaTeX}: теория и практика', true],
    ['title', '   ', false],
    ['localfield', 'Произвольное значение', true],
]);

test('years before 1000 and the current year are valid but future years do not count', function () {
    $this->travelTo(\Illuminate\Support\Carbon::parse('2030-10-12'));

    foreach ([900 => true, 2030 => true, 2031 => false, 0 => false, -1 => false] as $year => $valid) {
        $text = str_replace('year = {2020}', "year = {{$year}}", validArticleBib());
        $response = $this->postJson('/api/bib/check-gost', ['text' => $text])->assertOk()
            ->assertJsonPath('data.aggregated_metrics.Literature21Century', (int) ($valid && $year >= 2001));
        $errors = collect($response->json('data.errors'))
            ->filter(fn ($error) => str_contains($error['message'], '«Год» (year)'));
        expect($errors)->toHaveCount($valid ? 0 : 1);
    }

    expect(app(\App\Services\Bibliography\SourceNormalizer::class)->year('900'))->toBe(900);
});

test('it checks bibtex content against department requirements', function () {
    CourseRequirement::create([
        'course_number' => 1,
        'min_total_quantity' => 1,
        'min_foreign_lang' => 1,
        'min_current_periodicals' => 1,
        'min_21st_century' => 1,
    ]);

    $response = $this->postJson('/api/bib/check-department', [
        'text' => validArticleBib(),
    ]);

    $response
        ->assertOk()
        ->assertJsonPath('data.aggregated_metrics.totalQuantity', 1)
        ->assertJsonPath('data.department.passed_course', 1)
        ->assertJsonPath('data.department.checks.0.passed', true);
});

test('department verdict explains unmet thresholds in Russian', function () {
    CourseRequirement::create([
        'course_number' => 2,
        'min_total_quantity' => 10,
        'min_foreign_lang' => 2,
        'min_current_periodicals' => 2,
        'min_21st_century' => 2,
    ]);

    $response = $this->postJson('/api/bib/check-department', [
        'text' => validArticleBib(),
    ])->assertOk()
        ->assertJsonPath('data.department.best_match.passed_checks', 0);

    expect($response->json('data.department.verdict'))
        ->toContain('Для 2 курса выполнено 0 из 4 требований.')
        ->toContain('Всего источников — 1, нужно не менее 10.')
        ->toContain('Иностранные источники — 1, нужно не менее 2.')
        ->toContain('Научные периодические издания — 1, нужно не менее 2.')
        ->toContain('Источники XXI века — 1, нужно не менее 2.');

    $savedAnalysis = [
        'department' => $response->json('data.department'),
        'course_comparison_result' => 'Does not match department requirements. Closest course: 2 (0/4 checks passed).',
    ];
    expect(\App\Support\BibEditorViewData::make($savedAnalysis)['courseResult'])
        ->toBe($response->json('data.department.verdict'));
});

test('it checks bibtex content against external sources', function () {
    Http::preventStrayRequests();

    Http::fake(['api.crossref.org/works*' => Http::response(json_decode(file_get_contents(base_path('tests/Fixtures/bibliography/crossref-search.json')), true))]);

    $response = $this->postJson('/api/bib/check-external', [
        'text' => validArticleBib(),
    ]);

    $response
        ->assertOk()
        ->assertJsonPath('data.entries.smith2020.api_check.found', true)
        ->assertJsonPath('data.aggregated_metrics.api_found', 1);
});

test('it runs full bibtex check', function () {
    CourseRequirement::create([
        'course_number' => 1,
        'min_total_quantity' => 1,
        'min_foreign_lang' => 1,
        'min_current_periodicals' => 1,
        'min_21st_century' => 1,
    ]);

    Http::preventStrayRequests();

    Http::fake(['api.crossref.org/works*' => Http::response(json_decode(file_get_contents(base_path('tests/Fixtures/bibliography/crossref-search.json')), true))]);

    $response = $this->postJson('/api/bib/check-full', [
        'text' => validArticleBib(),
    ]);

    $response
        ->assertOk()
        ->assertJsonPath('data.entries.smith2020.api_check.found', true)
        ->assertJsonPath('data.department.passed_course', 1)
        ->assertJsonPath('data.aggregated_metrics.api_found', 1);
});
