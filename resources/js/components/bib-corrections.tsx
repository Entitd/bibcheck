import { Popover, PopoverButton, PopoverPanel } from '@headlessui/react';
import { Check, RotateCcw, WandSparkles, X } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import {
    Dialog,
    DialogClose,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from '@/components/ui/dialog';

type Suggestion = { before: string; after: string };
type Decision = Suggestion & {
    status: 'accepted' | 'rejected';
    provider: string;
    source_url?: string;
    fetched_at?: string;
};
type Candidate = {
    provider: string;
    similarity?: number;
    data: { title?: string; year?: number; url?: string };
    suggestions: Record<string, Suggestion>;
};
type Corrections = {
    id: number;
    revision: number;
    original: string;
    edited: string;
    entries: Record<string, Candidate[]>;
    decisions: Record<
        string,
        { candidate: number; fields: Record<string, Decision> }
    >;
};

export function useBibCorrections(
    historyId: number | undefined,
    refreshKey: string,
    onDecisionEdited: (previous: string, edited: string) => boolean,
) {
    const [data, setData] = useState<Corrections | null>(null);
    const [error, setError] = useState('');
    const [busy, setBusy] = useState(false);
    const [decisionStatus, setDecisionStatus] = useState('');
    const historyRef = useRef(historyId);
    historyRef.current = historyId;
    const load = useCallback(
        async (signal?: AbortSignal) => {
            if (!historyId) return;
            try {
                const response = await fetch(
                    `/check-history/${historyId}/corrections`,
                    { headers: { Accept: 'application/json' }, signal },
                );
                if (!response.ok)
                    throw new Error('Не удалось загрузить предложения.');
                const payload = await response.json();
                if (signal?.aborted || historyRef.current !== historyId) return;
                setData((current) =>
                    current?.id === historyId &&
                    current.revision > payload.data.revision
                        ? current
                        : payload.data,
                );
                setError('');
            } catch (err) {
                if (signal?.aborted || historyRef.current !== historyId) return;
                setError(
                    err instanceof Error ? err.message : 'Ошибка загрузки.',
                );
            }
        },
        [historyId],
    );
    useEffect(() => {
        const controller = new AbortController();
        void load(controller.signal);
        return () => controller.abort();
    }, [load, refreshKey]);

    async function change(
        action: string,
        entry?: string,
        candidate?: number,
        field?: string,
    ) {
        if (!data || data.id !== historyId || busy) return;
        setBusy(true);
        setDecisionStatus('');
        try {
            const token = document.cookie
                .split('; ')
                .find((item) => item.startsWith('XSRF-TOKEN='))
                ?.slice(11);
            const response = await fetch(
                `/check-history/${historyId}/corrections`,
                {
                    method: 'POST',
                    headers: {
                        Accept: 'application/json',
                        'Content-Type': 'application/json',
                        ...(token
                            ? { 'X-XSRF-TOKEN': decodeURIComponent(token) }
                            : {}),
                    },
                    body: JSON.stringify({
                        action,
                        entry,
                        candidate,
                        field,
                        revision: data.revision,
                    }),
                },
            );
            const payload = await response.json();
            if (!response.ok)
                throw new Error(
                    Object.values(payload.errors ?? {})
                        .flat()
                        .join(' ') ||
                        payload.message ||
                        'Не удалось сохранить решение.',
                );
            if (historyRef.current !== historyId) return;
            setData((current) =>
                current?.id === historyId &&
                current.revision > payload.data.revision
                    ? current
                    : payload.data,
            );
            if (data.edited !== payload.data.edited) {
                setDecisionStatus(
                    onDecisionEdited(data.edited, payload.data.edited)
                        ? 'Текст редактора обновлён.'
                        : 'Решение сохранено в снимке проверки. Текущий текст содержит отдельные правки.',
                );
            }
            setError('');
        } catch (err) {
            if (historyRef.current !== historyId) return;
            setError(err instanceof Error ? err.message : 'Ошибка сохранения.');
        } finally {
            setBusy(false);
        }
    }

    return {
        data: data?.id === historyId ? data : null,
        error,
        busy,
        decisionStatus,
        load,
        change,
    };
}

type CorrectionState = ReturnType<typeof useBibCorrections>;

export function getRecordCorrections(state: CorrectionState, key: string) {
    const candidates =
        state.data && Object.hasOwn(state.data.entries, key)
            ? state.data.entries[key]
            : [];
    const decision =
        state.data && Object.hasOwn(state.data.decisions, key)
            ? state.data.decisions[key]
            : undefined;
    const selected = decision?.candidate;
    return {
        candidates,
        selected,
        suggestions: candidates[selected ?? -1]?.suggestions ?? {},
        decisions: decision?.fields ?? {},
        choose: (index: number) => void state.change('select', key, index),
        decide: (action: 'accept' | 'reject' | 'undo', field: string) =>
            void state.change(action, key, selected, field),
        busy: state.busy,
    };
}

export type RecordCorrections = ReturnType<typeof getRecordCorrections>;

export function CorrectionSource({
    correction,
}: {
    correction: RecordCorrections;
}) {
    if (!correction.candidates.length) return null;

    return (
        <label className="grid gap-1.5 text-sm font-medium">
            Источник для сверки
            <select
                className="h-9 w-full min-w-0 rounded-md border border-input bg-background px-2 text-sm font-normal"
                value={correction.selected ?? ''}
                disabled={correction.busy}
                onChange={(event) =>
                    correction.choose(Number(event.target.value))
                }
            >
                <option value="" disabled>
                    Выбрать публикацию
                </option>
                {correction.candidates.map((item, index) => (
                    <option key={index} value={index}>
                        {item.data.title || 'Без названия'} · {item.provider}
                        {item.data.year ? ` · ${item.data.year}` : ''}
                        {typeof item.similarity === 'number'
                            ? ` · сходство названий ${Math.round(item.similarity)}%`
                            : ''}
                    </option>
                ))}
            </select>
        </label>
    );
}

export function FieldCorrection({
    correction,
    field,
    showBefore = false,
}: {
    correction: RecordCorrections;
    field: string;
    showBefore?: boolean;
}) {
    if (!Object.hasOwn(correction.suggestions, field)) return null;
    const suggestion = correction.suggestions[field];
    const decision = Object.hasOwn(correction.decisions, field)
        ? correction.decisions[field]
        : undefined;

    return (
        <div className="flex min-w-0 flex-wrap items-start gap-1.5 border-l-2 border-border px-2 text-xs">
            <div className="min-w-24 flex-1 wrap-anywhere whitespace-pre-wrap">
                {showBefore && (
                    <div className="text-muted-foreground">
                        {suggestion.before || 'Нет значения'}
                    </div>
                )}
                <span className="text-muted-foreground">
                    {decision
                        ? decision.status === 'accepted'
                            ? 'Принято: '
                            : 'Отклонено: '
                        : 'Предложение: '}
                </span>
                {suggestion.after}
            </div>
            {decision ? (
                <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="size-7"
                    disabled={correction.busy}
                    title="Отменить решение"
                    aria-label={`Отменить решение для поля ${field}`}
                    onClick={() => correction.decide('undo', field)}
                >
                    <RotateCcw />
                </Button>
            ) : (
                <div className="flex gap-0.5">
                    <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="size-7"
                        disabled={correction.busy}
                        title="Принять"
                        aria-label={`Принять предложение для поля ${field}`}
                        onClick={() => correction.decide('accept', field)}
                    >
                        <Check />
                    </Button>
                    <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="size-7"
                        disabled={correction.busy}
                        title="Отклонить"
                        aria-label={`Отклонить предложение для поля ${field}`}
                        onClick={() => correction.decide('reject', field)}
                    >
                        <X />
                    </Button>
                </div>
            )}
        </div>
    );
}

export function CorrectionsToolbar({
    historyId,
    state,
    editorContent,
    entryKey,
    recordKeys,
    onSelectEntry,
    onUseEdited,
}: {
    historyId: number;
    state: CorrectionState;
    editorContent: string;
    entryKey?: string;
    recordKeys?: string[];
    onSelectEntry?: (key: string) => void;
    onUseEdited: (text: string) => void;
}) {
    const { data, busy, error, decisionStatus, load, change } = state;
    const [entryChoice, setEntryChoice] = useState('');
    const [replacement, setReplacement] = useState<string | null>(null);
    const openResultRef = useRef<HTMLButtonElement>(null);
    const entryKeys = Object.keys(data?.entries ?? {}).filter(
        (key) => !recordKeys || recordKeys.includes(key),
    );
    const preferredEntry =
        !onSelectEntry && entryKeys.includes(entryChoice)
            ? entryChoice
            : entryKey;
    const activeEntry =
        preferredEntry && entryKeys.includes(preferredEntry)
            ? preferredEntry
            : onSelectEntry
              ? undefined
              : entryKeys[0];
    const correction = activeEntry
        ? getRecordCorrections(state, activeEntry)
        : undefined;

    return (
        <>
            <Popover className="shrink-0">
                <PopoverButton
                    as={Button}
                    type="button"
                    variant="ghost"
                    size="sm"
                >
                    <WandSparkles />
                    Исправления
                </PopoverButton>
                <PopoverPanel
                    anchor="bottom end"
                    className="z-40 max-h-[60dvh] w-96 max-w-[calc(100vw-1.5rem)] space-y-3 overflow-y-auto overscroll-contain rounded-lg border bg-popover p-3 text-popover-foreground shadow-lg [--anchor-gap:0.375rem]"
                >
                    {error && (
                        <p role="alert" className="text-sm text-destructive">
                            {error}{' '}
                            <button
                                type="button"
                                className="underline"
                                onClick={() => void load()}
                            >
                                Обновить
                            </button>
                        </p>
                    )}
                    {decisionStatus && (
                        <p
                            role="status"
                            className="text-xs text-muted-foreground"
                        >
                            {decisionStatus}
                        </p>
                    )}
                    {!data && !error && (
                        <p role="status" className="text-sm">
                            Загрузка…
                        </p>
                    )}
                    {data &&
                        (entryKeys.length ? (
                            <div className="space-y-3">
                                <label className="grid gap-1.5 text-sm font-medium">
                                    Запись
                                    <select
                                        className="h-9 w-full rounded-md border border-input bg-background px-2 font-mono text-sm"
                                        value={activeEntry ?? ''}
                                        onChange={(event) => {
                                            const key = event.target.value;
                                            if (onSelectEntry)
                                                onSelectEntry(key);
                                            else setEntryChoice(key);
                                        }}
                                    >
                                        {!activeEntry && (
                                            <option value="" disabled>
                                                Выберите запись
                                            </option>
                                        )}
                                        {entryKeys.map((key) => (
                                            <option key={key} value={key}>
                                                {key}
                                            </option>
                                        ))}
                                    </select>
                                </label>
                                {correction ? (
                                    <>
                                        <CorrectionSource
                                            correction={correction}
                                        />
                                        {Object.keys(
                                            correction.suggestions,
                                        ).map((field) => (
                                            <div
                                                key={field}
                                                className="space-y-1"
                                            >
                                                <span className="font-mono text-xs font-medium">
                                                    {field}
                                                </span>
                                                <FieldCorrection
                                                    correction={correction}
                                                    field={field}
                                                    showBefore
                                                />
                                            </div>
                                        ))}
                                        {correction.selected !== undefined &&
                                            !Object.keys(correction.suggestions)
                                                .length && (
                                                <p className="text-sm text-muted-foreground">
                                                    Поля совпадают.
                                                </p>
                                            )}
                                    </>
                                ) : entryKey ? (
                                    <p className="text-sm text-muted-foreground">
                                        Для выбранной записи предложений пока
                                        нет.
                                    </p>
                                ) : null}
                            </div>
                        ) : (
                            <p className="text-sm text-muted-foreground">
                                Предложений пока нет.
                            </p>
                        ))}
                    {data && (
                        <div className="grid gap-1 border-t pt-2 text-sm">
                            <a
                                className="rounded px-2 py-1 hover:bg-accent"
                                href={`/check-history/${historyId}/download/original`}
                            >
                                Скачать исходный .bib
                            </a>
                            <a
                                className="rounded px-2 py-1 hover:bg-accent"
                                href={`/check-history/${historyId}/download/edited`}
                            >
                                Скачать отредактированный .bib
                            </a>
                            <Button
                                type="button"
                                variant="ghost"
                                className="justify-start px-2"
                                ref={openResultRef}
                                disabled={
                                    busy ||
                                    data.original === data.edited ||
                                    editorContent === data.edited
                                }
                                onClick={() => {
                                    if (editorContent === data.original)
                                        onUseEdited(data.edited);
                                    else setReplacement(data.edited);
                                }}
                            >
                                Открыть результат в редакторе
                            </Button>
                            <Button
                                type="button"
                                variant="ghost"
                                className="justify-start px-2"
                                disabled={
                                    busy || !Object.keys(data.decisions).length
                                }
                                onClick={() => void change('reset')}
                            >
                                Отменить все изменения
                            </Button>
                            <details className="px-2 py-1">
                                <summary className="cursor-pointer">
                                    Просмотр .bib до / после
                                </summary>
                                <div className="mt-2 grid gap-2">
                                    <pre
                                        aria-label="Исходный .bib"
                                        className="max-h-32 overflow-auto rounded bg-muted p-2 text-xs"
                                    >
                                        {data.original}
                                    </pre>
                                    <pre
                                        aria-label="Исправленный .bib"
                                        className="max-h-32 overflow-auto rounded bg-muted p-2 text-xs"
                                    >
                                        {data.edited}
                                    </pre>
                                </div>
                            </details>
                            <a
                                className="rounded px-2 py-1 hover:bg-accent"
                                href={`/check-history/${historyId}/provenance`}
                            >
                                Скачать историю решений (.json)
                            </a>
                        </div>
                    )}
                </PopoverPanel>
            </Popover>
            <Dialog
                open={replacement !== null}
                onOpenChange={(open) => {
                    if (!open) setReplacement(null);
                }}
            >
                <DialogContent
                    className="max-h-[90dvh] overflow-y-auto sm:max-w-4xl"
                    onCloseAutoFocus={(event) => {
                        event.preventDefault();
                        openResultRef.current?.focus();
                    }}
                >
                    <DialogHeader>
                        <DialogTitle>Заменить текст редактора?</DialogTitle>
                        <DialogDescription>
                            Текст в редакторе отличается от снимка проверки. При
                            замене изменения, сделанные после проверки, могут
                            потеряться. Исправленный файл можно скачать
                            отдельно.
                        </DialogDescription>
                    </DialogHeader>
                    <div className="grid min-w-0 gap-4 sm:grid-cols-2">
                        <div className="min-w-0">
                            <h3 className="mb-2 text-sm font-medium">
                                Текущий текст
                            </h3>
                            <pre className="max-h-[35dvh] overflow-auto rounded-lg bg-muted p-3 text-xs">
                                {editorContent}
                            </pre>
                        </div>
                        <div className="min-w-0">
                            <h3 className="mb-2 text-sm font-medium">
                                Исправленный снимок
                            </h3>
                            <pre className="max-h-[35dvh] overflow-auto rounded-lg bg-muted p-3 text-xs">
                                {replacement}
                            </pre>
                        </div>
                    </div>
                    <DialogFooter className="flex-wrap">
                        <DialogClose asChild>
                            <Button type="button" variant="outline">
                                Вернуться в редактор
                            </Button>
                        </DialogClose>
                        <Button variant="outline" asChild>
                            <a
                                href={`/check-history/${historyId}/download/edited`}
                            >
                                Скачать исправленный .bib
                            </a>
                        </Button>
                        <Button
                            type="button"
                            variant="destructive"
                            onClick={() => {
                                if (replacement === null) return;
                                onUseEdited(replacement);
                                setReplacement(null);
                            }}
                        >
                            Заменить текст редактора
                        </Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>
        </>
    );
}
