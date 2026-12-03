<?php

namespace App\Services\Bibliography;

use App\Models\CheckHistory;
use App\Models\ExternalCheckRun;
use App\Services\Bibtex\FieldValidator;
use Illuminate\Validation\ValidationException;

class CorrectionService
{
    public function analysis(CheckHistory $history): array
    {
        $run = ExternalCheckRun::where('check_history_id', $history->id)->first();

        return $run ? app(ExternalCheckService::class)->payload($run)['analysis'] : ($history->analysis_data ?? []);
    }

    public function payload(CheckHistory $history): array
    {
        $entries = [];
        foreach ($this->analysis($history)['entries'] ?? [] as $key => $entry) {
            $check = $entry['api_check'] ?? [];
            $candidates = $check['candidates'] ?? [];
            if (! $candidates && ! empty($check['external_data'])) {
                $candidates[] = ['provider' => $check['provider'], 'data' => $check['external_data'], 'similarity' => $check['similarity'] ?? null];
            }
            foreach ($candidates as &$candidate) {
                $candidate['suggestions'] = [];
                foreach ($this->fields($candidate['data'], $entry['type']) as $field => $value) {
                    $before = $entry['fields'][$field] ?? '';
                    if ($value !== $before && FieldValidator::error($field, $value) === null) {
                        $candidate['suggestions'][$field] = ['before' => $before, 'after' => $value];
                    }
                }
            }
            unset($candidate);
            if ($candidates) {
                $entries[$key] = $candidates;
            }
        }

        return ['id' => $history->id, 'revision' => $history->correction_revision,
            'original' => $history->content, 'edited' => $history->edited_content ?? $history->content,
            'decisions' => $history->corrections ?? [], 'entries' => $entries];
    }

    public function change(CheckHistory $history, array $input): array
    {
        abort_if($history->correction_revision !== $input['revision'], 409, 'Версия изменилась. Обновите страницу.');
        $decisions = $history->corrections ?? [];
        $key = $input['entry'] ?? '';
        $action = $input['action'];
        if ($action === 'reset') {
            $decisions = [];
        } else {
            $candidates = $this->payload($history)['entries'][$key] ?? [];
            $index = $input['candidate'] ?? ($decisions[$key]['candidate'] ?? null);
            $candidate = $candidates[$index] ?? null;
            if (! $candidate) {
                throw ValidationException::withMessages(['candidate' => 'Выберите найденный источник.']);
            }
            if ($action === 'select') {
                // Changing the source rolls back its earlier field decisions.
                $decisions[$key] = ['candidate' => $index, 'fields' => []];
            } else {
                $field = $input['field'] ?? '';
                $suggestion = $candidate['suggestions'][$field] ?? null;
                if (! $suggestion || ($decisions[$key]['candidate'] ?? null) !== $index) {
                    throw ValidationException::withMessages(['field' => 'Сначала выберите источник и доступное предложение.']);
                }
                if ($action === 'undo') {
                    unset($decisions[$key]['fields'][$field]);
                } else {
                    $decisions[$key]['fields'][$field] = $suggestion + ['status' => $action === 'accept' ? 'accepted' : 'rejected',
                        'provider' => $candidate['provider'], 'source_id' => $candidate['data']['id'] ?? $candidate['data']['doi'] ?? null,
                        'source_url' => $candidate['data']['url'] ?? null, 'source_data' => $candidate['data'],
                        'fetched_at' => $candidate['data']['provenance']['fetched_at'] ?? null, 'decided_at' => now()->toIso8601String()];
                }
            }
        }
        $edited = $history->content;
        foreach ($decisions as $entryKey => $decision) {
            foreach ($decision['fields'] as $field => $change) {
                if ($change['status'] === 'accepted') {
                    $edited = app(BibtexPatcher::class)->replace($edited, (string) $entryKey, $field, $change['after']);
                }
            }
        }
        $history->update(['corrections' => $decisions, 'edited_content' => $edited, 'correction_revision' => $history->correction_revision + 1]);

        return $this->payload($history);
    }

    private function fields(array $data, string $type): array
    {
        $result = [];
        foreach (['title', 'year', 'doi', 'url', 'publisher', 'volume', 'pages'] as $field) {
            if (isset($data[$field]) && is_scalar($data[$field])) {
                $result[$field] = (string) $data[$field];
            }
        }
        if (! empty($data['issue'])) {
            $result['number'] = (string) $data['issue'];
        }
        if (! empty($data['container_title'])) {
            $result[in_array(strtolower($type), ['article', 'periodical']) ? 'journal' : 'booktitle'] = $data['container_title'];
        }
        $authors = [];
        foreach ($data['authors'] ?? [] as $author) {
            $authors[] = is_string($author) ? $author : (! empty($author['family']) ? $author['family'].(! empty($author['given']) ? ', '.$author['given'] : '') : ($author['name'] ?? ''));
        }
        if ($authors) {
            $result['author'] = implode(' and ', array_filter($authors));
        }
        $isbn = $data['isbn'] ?? null;
        if ($isbn) {
            $result['isbn'] = is_array($isbn) ? (string) reset($isbn) : (string) $isbn;
        }

        return $result;
    }
}
