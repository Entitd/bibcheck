import { Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import {
    CorrectionSource,
    FieldCorrection,
} from '@/components/bib-corrections';
import type { RecordCorrections } from '@/components/bib-corrections';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import type { BibtexRecord, BibtexRecordDraft } from '@/lib/bibtex-records';
import type { BibtexTypeTemplate } from '@/lib/bibtex-validator';

const typeLabels: Record<string, string> = {
    article: 'Статья',
    book: 'Книга',
    inbook: 'Часть книги',
    incollection: 'Глава сборника',
    inproceedings: 'Доклад в сборнике',
    online: 'Интернет-ресурс',
    report: 'Отчёт',
    thesis: 'Диссертация',
};

const fieldLabels: Record<string, string> = {
    address: 'Место издания',
    author: 'Автор',
    booktitle: 'Название книги или сборника',
    editor: 'Редактор издания',
    institution: 'Учреждение',
    journal: 'Журнал',
    number: 'Номер',
    organization: 'Организация',
    pages: 'Страницы',
    pagetotal: 'Количество страниц',
    publisher: 'Издательство',
    title: 'Название',
    type: 'Вид работы',
    url: 'Ссылка',
    urldate: 'Дата обращения',
    volume: 'Том',
    year: 'Год',
};

type Props = {
    bibtexTypes: BibtexTypeTemplate[];
    record?: BibtexRecord;
    draftId: string;
    correction?: RecordCorrections;
    correctionStatus?: string;
    onSave: (draft: BibtexRecordDraft) => string | undefined;
    onDelete: () => void;
};

export default function BibEntryForm({
    bibtexTypes,
    record,
    draftId,
    correction,
    correctionStatus,
    onSave,
    onDelete,
}: Props) {
    const rules = new Map(
        bibtexTypes.map(({ name, fields }) => [
            name.trim().toLowerCase(),
            fields.map((field) => field.trim().toLowerCase()).filter(Boolean),
        ]),
    );
    const types = [
        ...new Set(record ? [...rules.keys(), record.type] : rules.keys()),
    ].sort();
    const [drafts, setDrafts] = useState(
        new Map<string, { draft: BibtexRecordDraft; error?: string }>(),
    );
    const pending = drafts.get(draftId);
    const draft = pending?.draft ?? {
        type: record?.type ?? (rules.has('book') ? 'book' : types[0]),
        key: record?.key ?? '',
        values: Object.fromEntries(
            record?.fields.map(({ name, value }) => [name, value]) ?? [],
        ),
    };
    const requiredFields = new Set(rules.get(draft.type));
    const suggestedFields = Object.keys(correction?.suggestions ?? {});
    const visibleFields = new Set([
        ...requiredFields,
        ...(record?.fields.map(({ name }) => name) ?? []),
        ...suggestedFields,
    ]);

    const applyDraft = (next: BibtexRecordDraft) => {
        const key = record ? next.key : next.key.trim();
        const required = rules.get(next.type) ?? [];
        if (!/^[^\s,{}()%]+$/.test(key)) {
            return 'Введите ключ без пробелов, запятых, скобок и знака процента.';
        }
        if (!record && required.some((field) => !next.values[field]?.trim())) {
            return 'Заполните все обязательные поля.';
        }

        const fields = new Set([
            ...required,
            ...(record?.fields.map(({ name }) => name) ?? []),
            ...suggestedFields,
        ]);
        const values = Object.fromEntries(
            [...fields]
                .filter((field) => Object.hasOwn(next.values, field))
                .map((field) => [field, next.values[field]]),
        );
        return onSave({ ...next, key, values });
    };

    const storeDraft = (next: BibtexRecordDraft, error?: string) => {
        setDrafts((current) =>
            new Map(current).set(draftId, { draft: next, error }),
        );
    };

    const discardDraft = () => {
        setDrafts((current) => {
            if (!current.has(draftId)) return current;
            const next = new Map(current);
            next.delete(draftId);
            return next;
        });
    };

    const updateDraft = (change: Partial<BibtexRecordDraft>) => {
        const next = { ...draft, ...change };
        if (!record) {
            storeDraft(next);
            return;
        }

        const error = applyDraft(next);
        if (error) {
            storeDraft(next, error);
        } else {
            discardDraft();
        }
    };

    if (!types.length) {
        return (
            <p className="p-4 text-sm text-muted-foreground">
                Администратор ещё не настроил типы записей.
            </p>
        );
    }

    return (
        <form
            className="space-y-5 p-4 sm:p-5"
            onSubmit={(event) => {
                event.preventDefault();
                if (record) return;
                const error = applyDraft(draft);
                if (error) {
                    storeDraft(draft, error);
                } else {
                    discardDraft();
                }
            }}
        >
            <div>
                <h2 className="text-lg font-semibold">
                    {record ? 'Редактирование записи' : 'Новая запись'}
                </h2>
                <p className="mt-1 text-sm text-muted-foreground">
                    {record
                        ? 'Правки полей применяются к коду BibTeX сразу.'
                        : 'Поля со звёздочкой обязательны.'}
                </p>
            </div>
            {correction && <CorrectionSource correction={correction} />}
            {correctionStatus && (
                <p role="status" className="text-sm text-muted-foreground">
                    {correctionStatus}
                </p>
            )}
            <div className="grid gap-4 sm:grid-cols-2">
                <label className="grid gap-1.5 text-sm font-medium">
                    Тип записи
                    <select
                        value={draft.type}
                        onChange={(event) =>
                            updateDraft({ type: event.target.value })
                        }
                        className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm focus-visible:outline-ring"
                    >
                        {types.map((type) => (
                            <option key={type} value={type}>
                                {Object.hasOwn(typeLabels, type)
                                    ? `${typeLabels[type]} (${type})`
                                    : type}
                            </option>
                        ))}
                    </select>
                </label>
                <label className="grid gap-1.5 text-sm font-medium">
                    Ключ записи *
                    <Input
                        required
                        pattern={String.raw`[^\s,\{\}\(\)%]+`}
                        title="Ключ без пробелов, запятых, скобок и знака процента"
                        placeholder="ivanov2024"
                        value={draft.key}
                        onChange={(event) =>
                            updateDraft({ key: event.target.value })
                        }
                    />
                </label>
            </div>
            <div className="grid gap-4 border-t pt-5 sm:grid-cols-2">
                {[...visibleFields].map((field) => (
                    <div
                        key={field}
                        className={`grid min-w-0 content-start gap-1.5 ${field === 'title' ? 'sm:col-span-2' : ''}`}
                    >
                        <label className="grid gap-1.5 text-sm font-medium">
                            <span>
                                {Object.hasOwn(fieldLabels, field)
                                    ? `${fieldLabels[field]} (${field})`
                                    : field}
                                {requiredFields.has(field) && ' *'}
                            </span>
                            <textarea
                                rows={field === 'title' ? 2 : 1}
                                required={requiredFields.has(field)}
                                value={
                                    Object.hasOwn(draft.values, field)
                                        ? draft.values[field]
                                        : ''
                                }
                                onChange={(event) => {
                                    updateDraft({
                                        values: {
                                            ...draft.values,
                                            [field]: event.target.value,
                                        },
                                    });
                                }}
                                className="min-h-9 w-full resize-y rounded-md border border-input bg-background px-3 py-1.5 text-base shadow-xs outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 md:text-sm"
                            />
                        </label>
                        {correction && (
                            <FieldCorrection
                                correction={correction}
                                field={field}
                            />
                        )}
                    </div>
                ))}
            </div>
            <div className="border-t pt-4">
                {!record && (
                    <Button type="submit">
                        <Plus />
                        Добавить запись
                    </Button>
                )}
                {record && (
                    <Button
                        type="button"
                        variant="outline"
                        className="text-destructive hover:text-destructive"
                        onClick={() => {
                            if (
                                !window.confirm(
                                    `Удалить запись «${record.key}»?`,
                                )
                            )
                                return;

                            const deletedIndex = Number(
                                draftId.split(':', 1)[0],
                            );
                            setDrafts((current) => {
                                const next = new Map<
                                    typeof draftId,
                                    NonNullable<typeof pending>
                                >();
                                for (const [id, pendingDraft] of current) {
                                    if (id === draftId) continue;

                                    const separator = id.indexOf(':');
                                    const index =
                                        separator === -1
                                            ? -1
                                            : Number(id.slice(0, separator));
                                    const nextId =
                                        index > deletedIndex
                                            ? `${index - 1}${id.slice(separator)}`
                                            : id;
                                    next.set(nextId, pendingDraft);
                                }
                                return next;
                            });
                            onDelete();
                        }}
                    >
                        <Trash2 />
                        Удалить запись
                    </Button>
                )}
            </div>
            {pending?.error && (
                <p role="alert" className="text-sm text-destructive">
                    {pending.error}
                </p>
            )}
        </form>
    );
}
