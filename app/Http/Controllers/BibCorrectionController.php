<?php

namespace App\Http\Controllers;

use App\Models\CheckHistory;
use App\Services\Bibliography\CorrectionService;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;

class BibCorrectionController extends Controller
{
    private function history(Request $request, int $id): CheckHistory
    {
        abort_if($request->user()->isGuest() && $request->user()->isGuestSessionExpired(), 401);

        return CheckHistory::where('user_id', $request->user()->id)->findOrFail($id);
    }

    public function show(Request $request, int $id, CorrectionService $service)
    {
        return response()->json(['data' => $service->payload($this->history($request, $id))]);
    }

    public function update(Request $request, int $id, CorrectionService $service)
    {
        $history = $this->history($request, $id);
        $input = $request->validate(['revision' => 'required|integer|min:0', 'action' => 'required|in:select,accept,reject,undo,reset',
            'entry' => 'nullable|string|max:255', 'candidate' => 'nullable|integer|min:0|max:4', 'field' => 'nullable|string|max:50']);
        $data = DB::transaction(fn () => $service->change(CheckHistory::whereKey($history->id)->lockForUpdate()->firstOrFail(), $input));

        return response()->json(['data' => $data]);
    }

    public function provenance(Request $request, int $id)
    {
        $history = $this->history($request, $id);

        return response()->streamDownload(fn () => print (json_encode(['check_id' => $id, 'revision' => $history->correction_revision,
            'decisions' => $history->corrections ?? []], JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES)), 'bibliography_provenance.json', ['Content-Type' => 'application/json']);
    }

    public function download(Request $request, int $id, string $version)
    {
        $history = $this->history($request, $id);
        abort_unless(in_array($version, ['original', 'edited']), 404);
        $content = $version === 'original' ? $history->content : ($history->edited_content ?? $history->content);
        $filename = pathinfo(basename(str_replace('\\', '/', $history->filename)), PATHINFO_FILENAME);
        $filename = preg_replace('/[^\p{L}\p{N}._ -]/u', '_', $filename) ?: 'bibliography';

        return response()->streamDownload(fn () => print ($content), $filename.($version === 'edited' ? '_edited' : '_original').'.bib', ['Content-Type' => 'application/x-bibtex; charset=UTF-8']);
    }
}
