import { useCallback, useEffect, useState } from 'react';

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

const button =
    'rounded-lg border px-3 py-2 text-sm hover:bg-accent disabled:opacity-50';

export default function BibCorrections({
    historyId,
    refreshKey,
    onUseEdited,
}: {
    historyId: number;
    refreshKey: string;
    onUseEdited: (text: string) => void;
}) {
    const [data, setData] = useState<Corrections | null>(null);
    const [error, setError] = useState('');
    const [busy, setBusy] = useState(false);
    const load = useCallback(async () => {
        try {
            const response = await fetch(
                `/check-history/${historyId}/corrections`,
                { headers: { Accept: 'application/json' } },
            );
            if (!response.ok)
                throw new Error('Не удалось загрузить предложения.');
            const payload = await response.json();
            setData((current) =>
                current && current.revision > payload.data.revision
                    ? current
                    : payload.data,
            );
            setError('');
        } catch (err) {
            setError(err instanceof Error ? err.message : 'Ошибка загрузки.');
        }
    }, [historyId]);
    useEffect(() => {
        void load();
    }, [load, refreshKey]);

    async function change(
        action: string,
        entry?: string,
        candidate?: number,
        field?: string,
    ) {
        if (!data || busy) return;
        setBusy(true);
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
            setData((current) =>
                current && current.revision > payload.data.revision
                    ? current
                    : payload.data,
            );
            setError('');
        } catch (err) {
            setError(err instanceof Error ? err.message : 'Ошибка сохранения.');
        } finally {
            setBusy(false);
        }
    }

    return (
        <section
            className="space-y-4 rounded-3xl border bg-card p-4 shadow-sm"
            aria-label="Исправления источников"
        >
            <h2 className="text-lg font-semibold">
                Предложения по исправлению
            </h2>
            <p className="text-sm text-muted-foreground">
                Выберите подходящую публикацию и примите или отклоните изменения
                отдельных полей. Исправления применяются к сохранённому снимку
                проверки. Процент показывает сходство названий. Решения
                сохраняются автоматически.
            </p>
            {error && (
                <p role="alert" className="text-sm text-rose-700">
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
            {!data && !error && <p role="status">Загрузка…</p>}
            {data && (
                <>
                    <div className="flex flex-wrap gap-2">
                        <a
                            className={button}
                            href={`/check-history/${historyId}/download/original`}
                        >
                            Скачать исходный .bib
                        </a>
                        <a
                            className={button}
                            href={`/check-history/${historyId}/download/edited`}
                        >
                            Скачать отредактированный .bib
                        </a>
                        <button
                            type="button"
                            className={button}
                            disabled={
                                busy || !Object.keys(data.decisions).length
                            }
                            onClick={() => void change('reset')}
                        >
                            Отменить все изменения
                        </button>
                        <button
                            type="button"
                            className={button}
                            disabled={busy || data.original === data.edited}
                            onClick={() => onUseEdited(data.edited)}
                        >
                            Открыть результат в редакторе
                        </button>
                    </div>
                    {!Object.keys(data.entries).length && (
                        <p className="text-sm text-muted-foreground">
                            Предложения появятся после проверки во внешних
                            базах.
                        </p>
                    )}
                    {Object.entries(data.entries).map(([key, candidates]) => {
                        const selected = data.decisions[key]?.candidate;
                        return (
                            <div
                                key={key}
                                className="space-y-3 rounded-xl border p-3"
                            >
                                <h3 className="font-semibold">{key}</h3>
                                <div className="space-y-2">
                                    {candidates.map((candidate, index) => (
                                        <label
                                            key={index}
                                            className="flex cursor-pointer items-start gap-2 rounded-lg border p-3"
                                        >
                                            <input
                                                type="radio"
                                                name={`source-${key}`}
                                                checked={selected === index}
                                                disabled={busy}
                                                onChange={() =>
                                                    void change(
                                                        'select',
                                                        key,
                                                        index,
                                                    )
                                                }
                                                className="mt-1"
                                            />
                                            <span>
                                                <span className="block font-medium">
                                                    {candidate.data.title ||
                                                        'Без названия'}
                                                </span>
                                                <span className="text-sm text-muted-foreground">
                                                    {candidate.provider} ·{' '}
                                                    {candidate.data.year ||
                                                        'Год неизвестен'}
                                                    {typeof candidate.similarity ===
                                                    'number'
                                                        ? ` · Сходство ${Math.round(candidate.similarity)}%`
                                                        : ''}
                                                </span>
                                            </span>
                                        </label>
                                    ))}
                                </div>
                                {selected !== undefined &&
                                    candidates[selected] && (
                                        <>
                                            <div className="overflow-x-auto">
                                                <table className="block w-full text-left text-sm sm:table">
                                                    <thead className="hidden sm:table-header-group">
                                                        <tr>
                                                            <th className="p-2">
                                                                Поле
                                                            </th>
                                                            <th className="p-2">
                                                                До
                                                            </th>
                                                            <th className="p-2">
                                                                Предложение
                                                            </th>
                                                            <th className="p-2">
                                                                Решение
                                                            </th>
                                                        </tr>
                                                    </thead>
                                                    <tbody className="block sm:table-row-group">
                                                        {Object.entries(
                                                            candidates[selected]
                                                                .suggestions,
                                                        ).map(
                                                            ([
                                                                field,
                                                                suggestion,
                                                            ]) => {
                                                                const decision =
                                                                    data
                                                                        .decisions[
                                                                        key
                                                                    ]?.fields[
                                                                        field
                                                                    ];
                                                                return (
                                                                    <tr
                                                                        key={
                                                                            field
                                                                        }
                                                                        className="block border-t py-2 align-top sm:table-row sm:py-0"
                                                                    >
                                                                        <td className="block p-2 font-medium sm:table-cell">
                                                                            {
                                                                                field
                                                                            }
                                                                        </td>
                                                                        <td className="block p-2 break-words whitespace-pre-wrap sm:table-cell sm:max-w-xs">
                                                                            <span className="mr-2 font-medium sm:hidden">
                                                                                До:
                                                                            </span>
                                                                            {suggestion.before ||
                                                                                'Нет значения'}
                                                                        </td>
                                                                        <td className="block p-2 break-words whitespace-pre-wrap sm:table-cell sm:max-w-xs">
                                                                            <span className="mr-2 font-medium sm:hidden">
                                                                                Предложение:
                                                                            </span>
                                                                            {
                                                                                suggestion.after
                                                                            }
                                                                        </td>
                                                                        <td className="block space-y-2 p-2 sm:table-cell">
                                                                            {decision ? (
                                                                                <>
                                                                                    <p>
                                                                                        {decision.status ===
                                                                                        'accepted'
                                                                                            ? 'Принято'
                                                                                            : 'Отклонено'}{' '}
                                                                                        ·{' '}
                                                                                        {
                                                                                            decision.provider
                                                                                        }
                                                                                    </p>
                                                                                    {decision.fetched_at && (
                                                                                        <p className="text-xs">
                                                                                            Данные
                                                                                            получены:{' '}
                                                                                            {new Date(
                                                                                                decision.fetched_at,
                                                                                            ).toLocaleString(
                                                                                                'ru',
                                                                                            )}
                                                                                        </p>
                                                                                    )}
                                                                                    <button
                                                                                        type="button"
                                                                                        className={
                                                                                            button
                                                                                        }
                                                                                        disabled={
                                                                                            busy
                                                                                        }
                                                                                        onClick={() =>
                                                                                            void change(
                                                                                                'undo',
                                                                                                key,
                                                                                                selected,
                                                                                                field,
                                                                                            )
                                                                                        }
                                                                                    >
                                                                                        Отменить
                                                                                        решение
                                                                                    </button>
                                                                                </>
                                                                            ) : (
                                                                                <div className="flex flex-wrap gap-2">
                                                                                    <button
                                                                                        type="button"
                                                                                        className={
                                                                                            button
                                                                                        }
                                                                                        disabled={
                                                                                            busy
                                                                                        }
                                                                                        onClick={() =>
                                                                                            void change(
                                                                                                'accept',
                                                                                                key,
                                                                                                selected,
                                                                                                field,
                                                                                            )
                                                                                        }
                                                                                    >
                                                                                        Принять
                                                                                    </button>
                                                                                    <button
                                                                                        type="button"
                                                                                        className={
                                                                                            button
                                                                                        }
                                                                                        disabled={
                                                                                            busy
                                                                                        }
                                                                                        onClick={() =>
                                                                                            void change(
                                                                                                'reject',
                                                                                                key,
                                                                                                selected,
                                                                                                field,
                                                                                            )
                                                                                        }
                                                                                    >
                                                                                        Отклонить
                                                                                    </button>
                                                                                </div>
                                                                            )}
                                                                        </td>
                                                                    </tr>
                                                                );
                                                            },
                                                        )}
                                                    </tbody>
                                                </table>
                                            </div>
                                            {!Object.keys(
                                                candidates[selected]
                                                    .suggestions,
                                            ).length && (
                                                <p className="text-sm">
                                                    Поля совпадают, исправления
                                                    не требуются.
                                                </p>
                                            )}
                                        </>
                                    )}
                            </div>
                        );
                    })}
                    <details>
                        <summary className="cursor-pointer font-medium">
                            Просмотр .bib до / после
                        </summary>
                        <div className="mt-3 grid gap-3 lg:grid-cols-2">
                            <div>
                                <h3 className="mb-2 font-medium">До</h3>
                                <pre className="max-h-96 overflow-auto rounded-lg bg-muted p-3 text-xs">
                                    {data.original}
                                </pre>
                            </div>
                            <div>
                                <h3 className="mb-2 font-medium">После</h3>
                                <pre className="max-h-96 overflow-auto rounded-lg bg-muted p-3 text-xs">
                                    {data.edited}
                                </pre>
                            </div>
                        </div>
                    </details>
                    <a
                        className="inline-block text-sm underline"
                        href={`/check-history/${historyId}/provenance`}
                    >
                        Скачать историю решений и происхождение данных (.json)
                    </a>
                </>
            )}
        </section>
    );
}
