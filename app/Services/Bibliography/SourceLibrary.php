<?php

namespace App\Services\Bibliography;

use App\DTO\ProviderResult;
use App\DTO\SourceQuery;
use App\Models\SourceLookup;
use Illuminate\Support\Carbon;

class SourceLibrary
{
    public function key(string $provider, SourceQuery $query, ?string $identifier): string
    {
        $identity = $identifier ? [$identifier, $query->$identifier] : [$query->type, $query->title, $query->authors, $query->year];

        return hash('sha256', json_encode([$provider, config('bibliography.algorithm_version'), $identity]));
    }

    public function find(string $key): ?ProviderResult
    {
        $row = SourceLookup::where('lookup_key', $key)->where('expires_at', '>', now())->first();

        return $row ? new ProviderResult($row->provider, 'found', $row->candidates, true, $row->fetched_at->toIso8601String()) : null;
    }

    public function remember(string $key, ProviderResult $result, bool $identifier): void
    {
        // Only usable source records enter the library; failures are never cached here.
        if ($result->status !== 'found' || ! $result->candidates || collect($result->candidates)->contains(fn ($candidate) => ($candidate['metadata_complete'] ?? true) === false)) {
            return;
        }
        $ttl = config('bibliography.cache.'.($identifier ? 'identifier' : 'search'));
        $ttl = min($ttl, config('bibliography.providers.'.$result->provider.'.cache_ttl', $ttl));
        $fetched = $result->fetchedAt ? Carbon::parse($result->fetchedAt) : now();
        SourceLookup::updateOrCreate(['lookup_key' => $key], ['provider' => $result->provider,
            'candidates' => $result->candidates, 'fetched_at' => $fetched, 'expires_at' => $fetched->copy()->addSeconds($ttl)]);
    }
}
