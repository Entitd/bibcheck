import { Head, router, useForm, usePage } from '@inertiajs/react';
import {
    BookOpen,
    CheckCircle2,
    Code2,
    FileText,
    Upload,
    DatabaseZap,
    Save,
    TriangleAlert,
} from 'lucide-react';
import {
    useCallback,
    useEffect,
    useId,
    useMemo,
    useRef,
    useState,
} from 'react';
import BibCorrections from '@/components/bib-corrections';
import BibEntryCards from '@/components/bib-entry-cards';
import BibEntryForm from '@/components/bib-entry-form';
import ExternalSourceResult from '@/components/external-source-result';
import { Button } from '@/components/ui/button';
import { SidebarTrigger } from '@/components/ui/sidebar';
import AppLayout from '@/layouts/app-layout';
import { parseBibtexRecords, writeBibtexRecord } from '@/lib/bibtex-records';
import type { BibtexRecordDraft } from '@/lib/bibtex-records';
import { analyzeBibtex } from '@/lib/bibtex-validator';
import type {
    BibtexAnalysis,
    BibtexAnalysisError,
    BibtexEntry,
    BibtexTypeTemplate,
} from '@/lib/bibtex-validator';
type PageProps = {
    flash?: {
        success?: string;
        error?: string;
    };
};

type ExternalRun = {
    id: string;
    status: string;
    finished_entries?: number;
    total_entries?: number;
    analysis?: BibtexAnalysis;
};

async function externalRequest(
    url: string,
    body?: unknown,
    signal?: AbortSignal,
): Promise<ExternalRun> {
    const token = document.cookie
        .split('; ')
        .find((cookie) => cookie.startsWith('XSRF-TOKEN='))
        ?.slice(11);
    const response = await fetch(url, {
        method: body === undefined ? 'GET' : 'POST',
        credentials: 'same-origin',
        signal,
        headers: {
            Accept: 'application/json',
            'Content-Type': 'application/json',
            ...(token ? { 'X-XSRF-TOKEN': decodeURIComponent(token) } : {}),
        },
        body: body === undefined ? undefined : JSON.stringify(body),
    });
    const payload = await response.json();
    if (!response.ok)
        throw new Error(
            Object.values(payload.errors ?? {})
                .flat()
                .join(' ') ||
                payload.message ||
                'Не удалось выполнить проверку.',
        );
    return payload.data;
}

type BibEditorProps = {
    analysis?: BibtexAnalysis | null;
    externalCheckAvailable?: boolean;
    entries?: Record<string, BibtexEntry>;
    metrics?: Record<string, number | string>;
    errors?: BibtexAnalysisError[];
    bibtexTypes?: BibtexTypeTemplate[];
    checkHistory?: {
        id: number;
        filename: string;
        created_at: string;
    } | null;
};

function escapeHtml(text: string) {
    return text
        .replaceAll('&', '&amp;')
        .replaceAll('<', '&lt;')
        .replaceAll('>', '&gt;')
        .replaceAll('"', '&quot;');
}

function toErrorsMap(errors: BibtexAnalysisError[]) {
    return errors.reduce<Record<number, BibtexAnalysisError[]>>(
        (accumulator, error) => {
            if (!accumulator[error.line]) {
                accumulator[error.line] = [];
            }
            accumulator[error.line].push(error);
            return accumulator;
        },
        {},
    );
}

function isBlockingError(error: BibtexAnalysisError) {
    return error.severity === 'error' || error.severity === 'syntax';
}

function isPositiveVerdict(verdict?: string) {
    if (!verdict) {
        return false;
    }

    const normalized = verdict.toLowerCase();

    return (
        normalized.includes('соответствует') && !normalized.startsWith('не ')
    );
}

function getTypeTrigger(value: string, caretPosition: number) {
    const beforeCaret = value.slice(0, caretPosition);
    const match = beforeCaret.match(/(^|\s)(@[a-z_]*)$/i);

    if (!match) {
        return null;
    }

    const token = match[2];
    const query = token.slice(1).toLowerCase();

    return {
        query,
        start: beforeCaret.length - token.length,
        end: beforeCaret.length,
    };
}

function buildBibtexSnippet(type: BibtexTypeTemplate) {
    const key = `${type.name}_key`;
    const fields = type.fields.map((field) => `  ${field} = {}`).join(',\n');
    const snippet = fields.length
        ? `@${type.name}{${key},\n${fields}\n}`
        : `@${type.name}{${key}\n}`;

    return {
        snippet,
        keyStart: type.name.length + 2,
        keyEnd: type.name.length + 2 + key.length,
    };
}

export default function BibEditorPage({
    analysis,
    bibtexTypes = [],
    checkHistory,
    externalCheckAvailable = true,
}: BibEditorProps) {
    const page = usePage<PageProps>();
    const flash = page.props.flash;
    const saveFormId = useId();
    const [createMode, setCreateMode] = useState(!analysis?.raw_content);
    const [selectedRecordIndex, setSelectedRecordIndex] = useState<
        number | null
    >(null);
    const [recordStatus, setRecordStatus] = useState('');
    const [liveAnalysis, setLiveAnalysis] = useState<BibtexAnalysis>(
        () => analysis ?? analyzeBibtex('', bibtexTypes),
    );
    const [liveErrors, setLiveErrors] = useState<BibtexAnalysisError[]>(
        () => liveAnalysis.errors,
    );
    const [externalProcessing, setExternalProcessing] = useState(false);
    const [externalRun, setExternalRun] = useState<ExternalRun | null>(
        analysis?.external_run ?? null,
    );
    const [externalError, setExternalError] = useState('');
    const [correctionHistoryId, setCorrectionHistoryId] = useState<
        number | undefined
    >(checkHistory?.id ?? analysis?.check_id);
    const originalContentRef = useRef(analysis?.raw_content ?? '');
    const [snapshotChanged, setSnapshotChanged] = useState(false);
    const uploadForm = useForm({
        bib_file: null as File | null,
    });
    const updateForm = useForm({
        bib_content: analysis?.raw_content ?? '',
        original_filename: analysis?.original_filename ?? 'created_file.bib',
    });
    const contentRef = useRef(updateForm.data.bib_content);
    contentRef.current = updateForm.data.bib_content;
    const runActive =
        externalRun?.status === 'pending' || externalRun?.status === 'running';

    useEffect(() => {
        setExternalRun(analysis?.external_run ?? null);
        setCorrectionHistoryId(checkHistory?.id ?? analysis?.check_id);
        originalContentRef.current = analysis?.raw_content ?? '';
    }, [analysis, checkHistory?.id]);

    useEffect(() => {
        if (externalRun?.analysis)
            setSnapshotChanged(
                externalRun.analysis.raw_content !==
                    updateForm.data.bib_content,
            );
    }, [externalRun?.analysis, updateForm.data.bib_content]);

    useEffect(() => {
        if (!externalRun?.id || !runActive) return;
        const controller = new AbortController();
        let busy = false;
        const poll = async () => {
            if (busy) return;
            busy = true;
            try {
                const run = await externalRequest(
                    `/bibliography/external-checks/${externalRun.id}`,
                    undefined,
                    controller.signal,
                );
                setExternalRun(run);
                setExternalError('');
                if (run.analysis?.raw_content === contentRef.current) {
                    setLiveAnalysis(run.analysis);
                    setLiveErrors(run.analysis.errors);
                    setSnapshotChanged(false);
                } else {
                    setSnapshotChanged(true);
                }
            } catch (error) {
                if (!controller.signal.aborted)
                    setExternalError(
                        error instanceof Error
                            ? error.message
                            : 'Ошибка получения прогресса.',
                    );
            } finally {
                busy = false;
            }
        };
        void poll();
        const timer = window.setInterval(() => void poll(), 2500);
        return () => {
            controller.abort();
            window.clearInterval(timer);
        };
    }, [externalRun?.id, runActive]);

    const startExternalCheck = async () => {
        setExternalProcessing(true);
        setExternalError('');
        setSnapshotChanged(false);
        try {
            const run = await externalRequest(
                '/bibliography/external-checks',
                updateForm.data,
            );
            setExternalRun(run);
            setCorrectionHistoryId(run.analysis?.check_id);
            if (run.analysis?.raw_content === contentRef.current) {
                setLiveAnalysis(run.analysis);
                setLiveErrors(run.analysis.errors);
            } else {
                setSnapshotChanged(true);
            }
        } catch (error) {
            setExternalError(
                error instanceof Error
                    ? error.message
                    : 'Не удалось запустить проверку.',
            );
        } finally {
            setExternalProcessing(false);
        }
    };

    const setEditorData = updateForm.setData;
    const fileInputRef = useRef<HTMLInputElement>(null);
    const textareaRef = useRef<HTMLTextAreaElement | null>(null);
    const lineNumbersRef = useRef<HTMLDivElement | null>(null);
    const contentViewerRef = useRef<HTMLPreElement | null>(null);
    const pendingSelectionRef = useRef<{ start: number; end: number } | null>(
        null,
    );
    const [activeSuggestionIndex, setActiveSuggestionIndex] = useState(0);
    const [typeTrigger, setTypeTrigger] = useState<{
        query: string;
        start: number;
        end: number;
    } | null>(null);

    const runLocalAnalysis = useCallback(
        (value: string) => {
            const nextAnalysis = analyzeBibtex(value, bibtexTypes);

            setLiveAnalysis(nextAnalysis);
            setLiveErrors(nextAnalysis.errors);
        },
        [bibtexTypes],
    );

    useEffect(() => {
        const nextContent = analysis?.raw_content ?? '';
        const nextAnalysis =
            analysis ?? analyzeBibtex(nextContent, bibtexTypes);

        setLiveAnalysis(nextAnalysis);
        setLiveErrors(nextAnalysis.errors);
        setEditorData({
            bib_content: nextContent,
            original_filename:
                analysis?.original_filename ?? 'created_file.bib',
        });
    }, [analysis, bibtexTypes, setEditorData]);

    const errorsByLine = useMemo(() => toErrorsMap(liveErrors), [liveErrors]);
    const suggestedTypes = useMemo(() => {
        if (!typeTrigger) {
            return [];
        }

        const normalizedQuery = typeTrigger.query.trim();

        return bibtexTypes
            .filter((type) =>
                normalizedQuery.length === 0
                    ? true
                    : type.name.toLowerCase().startsWith(normalizedQuery),
            )
            .slice(0, 8);
    }, [bibtexTypes, typeTrigger]);
    const metricLabels: Record<string, string> = {
        totalQuantity: 'Всего источников',
        amountOfLiteratureInForeignLanguages: 'Иностранные языки',
        numberOfCurrentScientificPeriodicals: 'Научная периодика',
        Literature21Century: 'Источники XXI века',
        api_found: 'Подтверждено',
        api_not_found: 'Не найдено',
        api_errors: 'Проверка не завершена',
        verified_count: 'Подтверждено',
        mismatch_count: 'С расхождениями',
        partial_count: 'Частичное подтверждение',
        ambiguous_count: 'Неоднозначно',
        not_found_count: 'Не найдено',
        incomplete_count: 'Проверка не завершена',
        not_checkable_count: 'Нет подходящей проверки',
        invalid_input_count: 'Некорректный ввод',
        api_average_similarity: 'Средний процент совпадения',
    };
    const currentEntries = liveAnalysis.entries ?? {};
    const currentMetrics = liveAnalysis.aggregated_metrics ?? {};
    const verdict = liveAnalysis.course_comparison_result;
    const isSuccessVerdict = isPositiveVerdict(verdict);
    const hasEditorContent = updateForm.data.bib_content.trim().length > 0;
    const hasExternalResults = Object.values(currentEntries).some(
        (entry) => entry.api_check,
    );
    const errorTotal = liveErrors.filter(isBlockingError).length;
    const warningTotal = liveErrors.length - errorTotal;
    useEffect(() => {
        if (!suggestedTypes.length) {
            setActiveSuggestionIndex(0);
            return;
        }

        setActiveSuggestionIndex((currentIndex) =>
            Math.min(currentIndex, suggestedTypes.length - 1),
        );
    }, [suggestedTypes]);

    useEffect(() => {
        if (!pendingSelectionRef.current || !textareaRef.current) {
            return;
        }

        const { start, end } = pendingSelectionRef.current;
        textareaRef.current.focus();
        textareaRef.current.setSelectionRange(start, end);
        pendingSelectionRef.current = null;
    }, [updateForm.data.bib_content]);

    const applyTypeSuggestion = (type: BibtexTypeTemplate) => {
        if (!typeTrigger) {
            return;
        }

        const { snippet, keyStart, keyEnd } = buildBibtexSnippet(type);
        const nextValue =
            updateForm.data.bib_content.slice(0, typeTrigger.start) +
            snippet +
            updateForm.data.bib_content.slice(typeTrigger.end);
        const selectionStart = typeTrigger.start + keyStart;
        const selectionEnd = typeTrigger.start + keyEnd;

        pendingSelectionRef.current = {
            start: selectionStart,
            end: selectionEnd,
        };

        updateForm.setData('bib_content', nextValue);
        setTypeTrigger(null);
        analyzeText(nextValue);
    };

    const syncScroll = useCallback(() => {
        if (
            !textareaRef.current ||
            !lineNumbersRef.current ||
            !contentViewerRef.current
        ) {
            return;
        }

        lineNumbersRef.current.scrollTop = textareaRef.current.scrollTop;
        contentViewerRef.current.scrollTop = textareaRef.current.scrollTop;
        contentViewerRef.current.scrollLeft = textareaRef.current.scrollLeft;
    }, []);

    const analyzeText = (value: string) => {
        runLocalAnalysis(value);
    };

    const downloadText = (text: string, suffix: string) => {
        const url = URL.createObjectURL(
            new Blob([text], { type: 'application/x-bibtex;charset=utf-8' }),
        );
        const anchor = document.createElement('a');
        anchor.href = url;
        anchor.download = `${updateForm.data.original_filename.replace(/\.bib$/i, '')}_${suffix}.bib`;
        anchor.click();
        window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    };

    const lines = updateForm.data.bib_content.split(/\r\n|\r|\n/);
    const source = updateForm.data.bib_content;
    const records = useMemo(() => parseBibtexRecords(source), [source]);
    const showEntryForm = createMode && records !== null;
    const selectedRecord =
        selectedRecordIndex === null
            ? undefined
            : records?.[selectedRecordIndex];

    useEffect(() => {
        if (records === null) {
            setCreateMode(false);
        }
    }, [records]);

    const saveRecord = (draft: BibtexRecordDraft) => {
        if (!records) {
            return 'Не удалось разобрать структуру BibTeX.';
        }
        if (
            draft.key !== selectedRecord?.key &&
            records.some(({ key }) => key === draft.key)
        ) {
            return 'Запись с таким ключом уже есть в файле.';
        }

        const nextSource = writeBibtexRecord(source, selectedRecord, draft);
        const nextRecords =
            nextSource === null ? null : parseBibtexRecords(nextSource);
        const index =
            selectedRecord && selectedRecordIndex !== null
                ? selectedRecordIndex
                : records.length;
        if (
            nextSource === null ||
            !nextRecords ||
            nextRecords.length !== records.length + (selectedRecord ? 0 : 1) ||
            nextRecords[index]?.key !== draft.key ||
            nextRecords[index]?.type !== draft.type
        ) {
            return 'Не удалось собрать запись BibTeX. Проверьте фигурные скобки и значения полей.';
        }

        updateForm.setData('bib_content', nextSource);
        runLocalAnalysis(nextSource);
        setSelectedRecordIndex(index);
        setRecordStatus(selectedRecord ? '' : 'Запись добавлена.');
    };

    const deleteRecord = () => {
        if (!records || !selectedRecord || selectedRecordIndex === null) return;

        const nextSource =
            source.slice(0, selectedRecord.start) +
            source.slice(selectedRecord.end);
        updateForm.setData('bib_content', nextSource);
        runLocalAnalysis(nextSource);
        setSelectedRecordIndex(
            records.length > 1
                ? Math.min(selectedRecordIndex, records.length - 2)
                : null,
        );
        setRecordStatus(`Запись «${selectedRecord.key}» удалена.`);
    };

    const highlightedLines = lines.map((line, index) => {
        const lineErrors = errorsByLine[index + 1] ?? [];
        if (!lineErrors.length) {
            return escapeHtml(line) || ' ';
        }

        let html = escapeHtml(line);
        [...lineErrors]
            .sort((left, right) => right.column - left.column)
            .forEach((error) => {
                const start = Math.max((error.column ?? 1) - 1, 0);
                const length = error.length || 1;
                const className = isBlockingError(error)
                    ? 'border-b-2 border-rose-500 bg-rose-200/40'
                    : 'border-b-2 border-amber-500 bg-amber-200/40';

                html =
                    html.slice(0, start) +
                    `<span class="${className}">` +
                    html.slice(start, start + length) +
                    '</span>' +
                    html.slice(start + length);
            });

        return html || ' ';
    });

    return (
        <AppLayout
            editorActions={{
                onUpload: () => fileInputRef.current?.click(),
                onNewCheck: () => router.get('/'),
            }}
        >
            <Head title="Редактор BibTeX" />
            <input
                ref={fileInputRef}
                type="file"
                accept=".bib"
                hidden
                onChange={(event) => {
                    const input = event.target;
                    const file = input.files?.[0];
                    if (!file) {
                        return;
                    }

                    uploadForm.clearErrors();
                    uploadForm.setData('bib_file', file);
                    const reader = new FileReader();

                    reader.onload = () => {
                        const content =
                            typeof reader.result === 'string'
                                ? reader.result
                                : '';

                        updateForm.setData({
                            bib_content: content,
                            original_filename: file.name,
                        });
                        originalContentRef.current = content;
                        setSelectedRecordIndex(null);
                        setCreateMode(parseBibtexRecords(content) !== null);
                        setRecordStatus('');
                        setCorrectionHistoryId(undefined);
                        setExternalRun(null);
                        runLocalAnalysis(content);
                        input.value = '';
                    };

                    reader.onerror = () => {
                        uploadForm.setError(
                            'bib_file',
                            'Не удалось прочитать файл.',
                        );
                        input.value = '';
                    };

                    reader.readAsText(file);
                }}
            />

            <div className="mx-auto w-full max-w-[1600px] px-4 py-6 sm:px-7 lg:py-9">
                <div className="flex flex-col gap-5">
                    <SidebarTrigger
                        variant="outline"
                        className="size-9 self-start md:hidden"
                    />
                    <div className="flex flex-wrap items-end justify-between gap-5">
                        <div>
                            <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">
                                Библиография
                            </h1>
                            <p className="mt-2 text-sm text-muted-foreground">
                                {checkHistory
                                    ? 'Сохранённая проверка'
                                    : 'Создание, редактирование и проверка файлов BibTeX'}
                            </p>
                        </div>
                        <Button
                            variant="outline"
                            onClick={() => fileInputRef.current?.click()}
                        >
                            <Upload />
                            Загрузить .bib
                        </Button>
                    </div>
                    {uploadForm.errors.bib_file && (
                        <div
                            role="alert"
                            className="rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700"
                        >
                            {uploadForm.errors.bib_file}
                        </div>
                    )}

                    {flash?.success && (
                        <div className="rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
                            {flash.success}
                        </div>
                    )}

                    {flash?.error && (
                        <div className="rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
                            {flash.error}
                        </div>
                    )}

                    {externalError && (
                        <p role="alert" className="text-sm text-rose-700">
                            {externalError}
                        </p>
                    )}
                    <section aria-label="Рабочая область BibTeX">
                        <form
                            id={saveFormId}
                            onSubmit={(event) => {
                                event.preventDefault();
                                if (analysis) {
                                    updateForm.post('/update-bib');
                                    return;
                                }

                                updateForm.post('/create-bib');
                            }}
                        />
                        <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_minmax(280px,320px)]">
                            <div className="min-w-0">
                                <div className="overflow-hidden rounded-xl border bg-card shadow-xs">
                                    <div className="border-b border-border px-4 py-4">
                                        <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
                                            <div className="min-w-0 flex-1">
                                                <label
                                                    htmlFor="bib-filename"
                                                    className="flex items-center gap-2 text-sm font-medium"
                                                >
                                                    <FileText className="size-4 text-primary" />
                                                    Имя файла
                                                </label>
                                                <input
                                                    id="bib-filename"
                                                    form={saveFormId}
                                                    value={
                                                        updateForm.data
                                                            .original_filename
                                                    }
                                                    onChange={(event) =>
                                                        updateForm.setData(
                                                            'original_filename',
                                                            event.target.value,
                                                        )
                                                    }
                                                    className="mt-2 w-full max-w-sm rounded-md border border-input bg-background px-3 py-2 text-sm font-medium text-foreground transition outline-none focus:border-ring focus:ring-2 focus:ring-ring/30"
                                                    placeholder="created_file.bib"
                                                />
                                                {updateForm.errors
                                                    .original_filename && (
                                                    <div className="mt-2 text-xs text-rose-600">
                                                        {
                                                            updateForm.errors
                                                                .original_filename
                                                        }
                                                    </div>
                                                )}
                                            </div>
                                            <Button
                                                type="submit"
                                                form={saveFormId}
                                                disabled={
                                                    updateForm.processing ||
                                                    !hasEditorContent
                                                }
                                            >
                                                <Save />
                                                {updateForm.processing
                                                    ? 'Сохранение…'
                                                    : analysis
                                                      ? 'Сохранить изменения'
                                                      : 'Создать и проверить'}
                                            </Button>
                                        </div>
                                    </div>

                                    <div className="flex flex-wrap items-center justify-between gap-2 border-b bg-muted/40 px-4 py-2">
                                        <div
                                            role="group"
                                            aria-label="Режим редактора"
                                            className="flex flex-wrap gap-1"
                                        >
                                            <Button
                                                size="sm"
                                                variant={
                                                    showEntryForm
                                                        ? 'secondary'
                                                        : 'ghost'
                                                }
                                                aria-pressed={showEntryForm}
                                                disabled={records === null}
                                                onClick={() => {
                                                    setCreateMode(true);
                                                    setTypeTrigger(null);
                                                }}
                                            >
                                                <BookOpen />
                                                Записи
                                                {records
                                                    ? ` (${records.length})`
                                                    : ''}
                                            </Button>
                                            <Button
                                                size="sm"
                                                variant={
                                                    !showEntryForm
                                                        ? 'secondary'
                                                        : 'ghost'
                                                }
                                                aria-pressed={!showEntryForm}
                                                onClick={() =>
                                                    setCreateMode(false)
                                                }
                                            >
                                                <Code2 />
                                                Код BibTeX
                                            </Button>
                                        </div>
                                        {!showEntryForm && (
                                            <span className="text-xs text-muted-foreground">
                                                Строк: {lines.length}
                                            </span>
                                        )}
                                    </div>

                                    {records === null && (
                                        <p
                                            role="status"
                                            className="border-b border-border bg-amber-50 px-4 py-3 text-sm text-amber-900 dark:bg-amber-950 dark:text-amber-100"
                                        >
                                            Не удалось разобрать синтаксис
                                            BibTeX. Исправьте структуру записей
                                            в текстовом редакторе, чтобы открыть
                                            форму.
                                        </p>
                                    )}

                                    <div
                                        className={
                                            showEntryForm
                                                ? 'grid min-w-0 min-[1500px]:grid-cols-[190px_minmax(0,1fr)]'
                                                : 'hidden'
                                        }
                                    >
                                        <BibEntryCards
                                            records={records ?? []}
                                            selected={
                                                selectedRecord
                                                    ? selectedRecordIndex
                                                    : null
                                            }
                                            onSelect={(index) => {
                                                setSelectedRecordIndex(index);
                                                setRecordStatus('');
                                            }}
                                        />
                                        <div className="min-w-0">
                                            <BibEntryForm
                                                bibtexTypes={bibtexTypes}
                                                record={selectedRecord}
                                                draftId={
                                                    selectedRecord
                                                        ? `${selectedRecordIndex}:${source.slice(selectedRecord.start, selectedRecord.end)}`
                                                        : 'new'
                                                }
                                                onSave={saveRecord}
                                                onDelete={deleteRecord}
                                            />
                                            {recordStatus && (
                                                <p
                                                    role="status"
                                                    className="px-4 pb-4 text-sm text-muted-foreground"
                                                >
                                                    {recordStatus}
                                                </p>
                                            )}
                                        </div>
                                    </div>

                                    <div
                                        className={
                                            showEntryForm
                                                ? 'hidden'
                                                : 'flex min-h-[520px] overflow-hidden'
                                        }
                                    >
                                        <div
                                            ref={lineNumbersRef}
                                            className="w-14 overflow-hidden border-r border-border bg-muted/30 py-4 text-right font-mono text-sm text-muted-foreground"
                                        >
                                            {lines.map((_, index) => {
                                                const lineErrors =
                                                    errorsByLine[index + 1] ??
                                                    [];
                                                const title = lineErrors
                                                    .map((item) => item.message)
                                                    .join(' | ');

                                                return (
                                                    <div
                                                        key={index}
                                                        className={`h-6 px-3 ${
                                                            lineErrors.some(
                                                                isBlockingError,
                                                            )
                                                                ? 'font-semibold text-rose-600'
                                                                : lineErrors.length
                                                                  ? 'font-semibold text-amber-600'
                                                                  : ''
                                                        }`}
                                                        title={title}
                                                    >
                                                        {index + 1}
                                                    </div>
                                                );
                                            })}
                                        </div>

                                        <div className="relative min-w-0 flex-1">
                                            <pre
                                                ref={contentViewerRef}
                                                aria-hidden="true"
                                                className="pointer-events-none absolute inset-0 overflow-hidden p-4 font-mono text-sm leading-6 whitespace-pre text-transparent"
                                                dangerouslySetInnerHTML={{
                                                    __html: highlightedLines.join(
                                                        '\n',
                                                    ),
                                                }}
                                            />
                                            <textarea
                                                ref={textareaRef}
                                                spellCheck={false}
                                                value={
                                                    updateForm.data.bib_content
                                                }
                                                onChange={(event) => {
                                                    const nextValue =
                                                        event.target.value;
                                                    updateForm.setData(
                                                        'bib_content',
                                                        nextValue,
                                                    );
                                                    setTypeTrigger(
                                                        getTypeTrigger(
                                                            nextValue,
                                                            event.target
                                                                .selectionStart ??
                                                                nextValue.length,
                                                        ),
                                                    );
                                                    analyzeText(nextValue);
                                                }}
                                                onClick={(event) =>
                                                    setTypeTrigger(
                                                        getTypeTrigger(
                                                            event.currentTarget
                                                                .value,
                                                            event.currentTarget
                                                                .selectionStart ??
                                                                event
                                                                    .currentTarget
                                                                    .value
                                                                    .length,
                                                        ),
                                                    )
                                                }
                                                onKeyUp={(event) =>
                                                    setTypeTrigger(
                                                        getTypeTrigger(
                                                            event.currentTarget
                                                                .value,
                                                            event.currentTarget
                                                                .selectionStart ??
                                                                event
                                                                    .currentTarget
                                                                    .value
                                                                    .length,
                                                        ),
                                                    )
                                                }
                                                onBlur={() => {
                                                    window.setTimeout(
                                                        () =>
                                                            setTypeTrigger(
                                                                null,
                                                            ),
                                                        120,
                                                    );
                                                }}
                                                onKeyDown={(event) => {
                                                    if (
                                                        !suggestedTypes.length
                                                    ) {
                                                        return;
                                                    }

                                                    if (
                                                        event.key ===
                                                        'ArrowDown'
                                                    ) {
                                                        event.preventDefault();
                                                        setActiveSuggestionIndex(
                                                            (currentIndex) =>
                                                                (currentIndex +
                                                                    1) %
                                                                suggestedTypes.length,
                                                        );
                                                    }

                                                    if (
                                                        event.key === 'ArrowUp'
                                                    ) {
                                                        event.preventDefault();
                                                        setActiveSuggestionIndex(
                                                            (currentIndex) =>
                                                                (currentIndex -
                                                                    1 +
                                                                    suggestedTypes.length) %
                                                                suggestedTypes.length,
                                                        );
                                                    }

                                                    if (
                                                        event.key === 'Tab' ||
                                                        event.key === 'Enter'
                                                    ) {
                                                        event.preventDefault();
                                                        applyTypeSuggestion(
                                                            suggestedTypes[
                                                                activeSuggestionIndex
                                                            ],
                                                        );
                                                    }

                                                    if (
                                                        event.key === 'Escape'
                                                    ) {
                                                        setTypeTrigger(null);
                                                    }
                                                }}
                                                onScroll={syncScroll}
                                                placeholder={`@book{key,
  title = {Название},
  author = {Автор},
  year = {2024}
}`}
                                                className="relative h-full min-h-[520px] w-full resize-none overflow-auto bg-transparent p-4 font-mono text-sm leading-6 text-foreground outline-none"
                                            />
                                            {suggestedTypes.length > 0 && (
                                                <div className="absolute right-4 bottom-4 z-20 w-full max-w-md rounded-2xl border border-border bg-background/95 p-2 shadow-xl backdrop-blur">
                                                    <div className="px-2 pb-2 text-[11px] font-medium tracking-[0.12em] text-muted-foreground uppercase">
                                                        BibTeX types from
                                                        database
                                                    </div>
                                                    <div className="space-y-1">
                                                        {suggestedTypes.map(
                                                            (type, index) => (
                                                                <button
                                                                    key={
                                                                        type.id
                                                                    }
                                                                    type="button"
                                                                    onMouseDown={(
                                                                        event,
                                                                    ) => {
                                                                        event.preventDefault();
                                                                        applyTypeSuggestion(
                                                                            type,
                                                                        );
                                                                    }}
                                                                    className={`flex w-full items-start justify-between gap-3 rounded-xl px-3 py-2 text-left transition ${
                                                                        index ===
                                                                        activeSuggestionIndex
                                                                            ? 'bg-accent text-accent-foreground'
                                                                            : 'hover:bg-muted'
                                                                    }`}
                                                                >
                                                                    <div className="min-w-0">
                                                                        <div className="font-mono text-sm font-semibold">
                                                                            @
                                                                            {
                                                                                type.name
                                                                            }
                                                                        </div>
                                                                        <div className="mt-1 text-xs text-muted-foreground">
                                                                            {type
                                                                                .fields
                                                                                .length
                                                                                ? type.fields.join(
                                                                                      ', ',
                                                                                  )
                                                                                : 'No fields configured'}
                                                                        </div>
                                                                    </div>
                                                                    <div className="shrink-0 rounded-full border border-border px-2 py-1 text-[10px] font-semibold tracking-[0.12em] text-muted-foreground uppercase">
                                                                        {
                                                                            type
                                                                                .fields
                                                                                .length
                                                                        }{' '}
                                                                        fields
                                                                    </div>
                                                                </button>
                                                            ),
                                                        )}
                                                    </div>
                                                </div>
                                            )}
                                        </div>
                                    </div>
                                </div>
                            </div>

                            <div className="space-y-4">
                                <section className="rounded-xl border bg-card p-5 shadow-xs">
                                    <h2 className="font-semibold">
                                        Проверка файла
                                    </h2>
                                    <div className="mt-3 grid grid-cols-2 gap-3">
                                        <div className="rounded-lg bg-rose-50 p-3 text-rose-800 dark:bg-rose-950 dark:text-rose-200">
                                            <div className="text-xl font-semibold tabular-nums">
                                                {errorTotal}
                                            </div>
                                            <div className="text-xs">
                                                Ошибки
                                            </div>
                                        </div>
                                        <div className="rounded-lg bg-amber-50 p-3 text-amber-900 dark:bg-amber-950 dark:text-amber-200">
                                            <div className="text-xl font-semibold tabular-nums">
                                                {warningTotal}
                                            </div>
                                            <div className="text-xs">
                                                Предупреждения
                                            </div>
                                        </div>
                                    </div>
                                    {hasEditorContent ? (
                                        <Button
                                            variant="outline"
                                            className="mt-4 w-full"
                                            disabled={
                                                externalProcessing ||
                                                runActive ||
                                                !externalCheckAvailable
                                            }
                                            onClick={() =>
                                                void startExternalCheck()
                                            }
                                        >
                                            <DatabaseZap />
                                            {externalProcessing || runActive
                                                ? 'Идёт проверка…'
                                                : 'Проверить во внешних базах'}
                                        </Button>
                                    ) : (
                                        <p className="mt-4 text-sm text-muted-foreground">
                                            Добавьте запись или загрузите файл,
                                            чтобы увидеть результаты проверки.
                                        </p>
                                    )}
                                </section>
                                {hasEditorContent ? (
                                    <>
                                        <section
                                            className={`rounded-2xl border p-5 ${
                                                isSuccessVerdict
                                                    ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
                                                    : 'border-rose-200 bg-rose-50 text-rose-900'
                                            }`}
                                        >
                                            <div className="flex items-center gap-2 text-sm font-semibold">
                                                {isSuccessVerdict ? (
                                                    <CheckCircle2 className="h-4 w-4" />
                                                ) : (
                                                    <TriangleAlert className="h-4 w-4" />
                                                )}
                                                <span>Итог проверки</span>
                                            </div>
                                            <p className="mt-3 text-sm leading-6">
                                                {verdict}
                                            </p>
                                        </section>

                                        <section className="rounded-2xl border border-border bg-background p-5">
                                            <h2 className="text-sm font-semibold text-foreground">
                                                Метрики
                                            </h2>
                                            <div className="mt-4 space-y-3">
                                                {Object.entries(
                                                    currentMetrics,
                                                ).filter(
                                                    ([key]) =>
                                                        ![
                                                            'api_found',
                                                            'api_not_found',
                                                            'api_errors',
                                                        ].includes(key) ||
                                                        !(
                                                            'verified_count' in
                                                            currentMetrics
                                                        ),
                                                ).length ? (
                                                    Object.entries(
                                                        currentMetrics,
                                                    ).map(([key, value]) => (
                                                        <div
                                                            key={key}
                                                            className="flex items-center justify-between gap-3 border-b border-border pb-3 text-sm last:border-b-0 last:pb-0"
                                                        >
                                                            <span className="text-muted-foreground">
                                                                {metricLabels[
                                                                    key
                                                                ] ?? key}
                                                            </span>
                                                            <span className="font-semibold text-foreground">
                                                                {value}
                                                                {key ===
                                                                'api_average_similarity'
                                                                    ? '%'
                                                                    : ''}
                                                            </span>
                                                        </div>
                                                    ))
                                                ) : (
                                                    <p className="text-sm text-muted-foreground">
                                                        Метрики пока недоступны.
                                                    </p>
                                                )}
                                            </div>
                                        </section>

                                        <section className="rounded-2xl border border-border bg-background p-5">
                                            <h2 className="text-sm font-semibold text-foreground">
                                                Проверка источников
                                            </h2>
                                            <p className="mt-2 text-xs text-muted-foreground">
                                                Проверяются существование
                                                публикации и библиографические
                                                данные. Наличие записи не
                                                подтверждает научные выводы.
                                            </p>
                                            {snapshotChanged && (
                                                <p
                                                    role="status"
                                                    className="mt-3 text-sm"
                                                >
                                                    Проверяется предыдущая
                                                    версия текста. Результаты
                                                    сохранены в истории.
                                                </p>
                                            )}
                                            {externalRun && (
                                                <p
                                                    role="status"
                                                    className="mt-3 text-sm"
                                                >
                                                    {externalRun.status ===
                                                    'cancelled'
                                                        ? 'Проверка отменена'
                                                        : `Обработано: ${externalRun.finished_entries ?? 0} из ${externalRun.total_entries ?? '…'}`}
                                                </p>
                                            )}
                                            {runActive && (
                                                <button
                                                    type="button"
                                                    className="mt-2 text-sm underline"
                                                    onClick={async () => {
                                                        try {
                                                            setExternalRun(
                                                                await externalRequest(
                                                                    `/bibliography/external-checks/${externalRun?.id}/cancel`,
                                                                    {},
                                                                ),
                                                            );
                                                        } catch (error) {
                                                            setExternalError(
                                                                error instanceof
                                                                    Error
                                                                    ? error.message
                                                                    : 'Ошибка отмены.',
                                                            );
                                                        }
                                                    }}
                                                >
                                                    Отменить проверку
                                                </button>
                                            )}
                                            <div className="mt-4 space-y-3">
                                                {hasExternalResults ? (
                                                    Object.entries(
                                                        currentEntries,
                                                    ).map(([key, entry]) => (
                                                        <ExternalSourceResult
                                                            key={key}
                                                            entryKey={key}
                                                            check={
                                                                entry.api_check
                                                            }
                                                        />
                                                    ))
                                                ) : (
                                                    <p className="text-sm text-muted-foreground">
                                                        Запустите проверку
                                                        источников в Crossref,
                                                        Open Library, DataCite и
                                                        DBLP.
                                                    </p>
                                                )}
                                            </div>
                                        </section>
                                    </>
                                ) : null}
                            </div>
                        </div>
                    </section>
                    {hasEditorContent && !correctionHistoryId && (
                        <div className="flex flex-wrap gap-2">
                            <button
                                type="button"
                                className="rounded-xl border px-4 py-2 text-sm hover:bg-accent"
                                onClick={() =>
                                    downloadText(
                                        originalContentRef.current ||
                                            updateForm.data.bib_content,
                                        'original',
                                    )
                                }
                            >
                                Скачать исходный текст .bib
                            </button>
                            <button
                                type="button"
                                className="rounded-xl border px-4 py-2 text-sm hover:bg-accent"
                                onClick={() =>
                                    downloadText(
                                        updateForm.data.bib_content,
                                        'edited',
                                    )
                                }
                            >
                                Скачать текст редактора .bib
                            </button>
                        </div>
                    )}
                    {correctionHistoryId && (
                        <BibCorrections
                            key={correctionHistoryId}
                            historyId={correctionHistoryId}
                            refreshKey={`${externalRun?.status}:${externalRun?.finished_entries}`}
                            onUseEdited={(text) => {
                                setSelectedRecordIndex(null);
                                setRecordStatus('');
                                updateForm.setData('bib_content', text);
                                runLocalAnalysis(text);
                            }}
                        />
                    )}
                </div>
            </div>
        </AppLayout>
    );
}
