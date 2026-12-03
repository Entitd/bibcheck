import { Plus, Trash2 } from 'lucide-react';
import type { ChangeEvent } from 'react';
import { useId, useState } from 'react';
import {
    CorrectionSource,
    FieldCorrection,
} from '@/components/bib-corrections';
import type { RecordCorrections } from '@/components/bib-corrections';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { bibtexFieldError, bibtexFieldRule } from '@/lib/bibtex-fields';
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

const fieldOrder = [
    'title',
    'subtitle',
    'author',
    'editor',
    'translator',
    'year',
    'month',
    'date',
    'origdate',
    'journaltitle',
    'journal',
    'booktitle',
    'eventtitle',
    'eventdate',
    'series',
    'volume',
    'number',
    'edition',
    'chapter',
    'pages',
    'pagetotal',
    'type',
    'version',
    'publisher',
    'institution',
    'school',
    'organization',
    'location',
    'address',
    'howpublished',
    'language',
    'langid',
    'hyphenation',
    'doi',
    'isbn',
    'issn',
    'eprinttype',
    'eprint',
    'url',
    'urldate',
    'keywords',
    'note',
];

const fieldPriority = new Map(fieldOrder.map((field, index) => [field, index]));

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
    const fieldId = useId();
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
    const fieldsFor = (type: string) =>
        [
            ...new Set([
                ...(rules.get(type) ?? []),
                ...(record?.fields.map(({ name }) => name) ?? []),
                ...suggestedFields,
            ]),
        ].sort(
            (left, right) =>
                (fieldPriority.get(left) ?? fieldOrder.length) -
                (fieldPriority.get(right) ?? fieldOrder.length),
        );
    const visibleFields = fieldsFor(draft.type);

    const applyDraft = (next: BibtexRecordDraft) => {
        const key = record ? next.key : next.key.trim();
        const required = rules.get(next.type) ?? [];
        if (!/^[^\s,{}()%]+$/.test(key)) {
            return 'Введите ключ без пробелов, запятых, скобок и знака процента.';
        }
        if (!record && required.some((field) => !next.values[field]?.trim())) {
            return 'Заполните все обязательные поля.';
        }

        const previous = new Map(
            record?.fields.map(({ name, value }) => [name, value]),
        );
        const values: Record<string, string> = Object.create(null);
        for (const field of fieldsFor(next.type)) {
            if (!Object.hasOwn(next.values, field)) continue;

            const value = next.values[field];
            if (
                !value.trim() &&
                !required.includes(field) &&
                !previous.has(field)
            )
                continue;

            if (previous.get(field) !== value) {
                const error = bibtexFieldError(field, value);
                if (error) return error;
            }

            values[field] = value;
        }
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
            className="space-y-3 p-3 sm:px-4"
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
                <h2 className="text-base font-semibold">
                    {record ? 'Редактирование записи' : 'Новая запись'}
                </h2>
                <p className="mt-0.5 text-xs text-muted-foreground">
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
            <div className="grid gap-3 sm:grid-cols-2">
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
            <div className="grid gap-3 border-t pt-3 sm:grid-cols-2">
                {visibleFields.map((field) => {
                    const rule = bibtexFieldRule(field);
                    const value = Object.hasOwn(draft.values, field)
                        ? draft.values[field]
                        : '';
                    const required = requiredFields.has(field);
                    const error =
                        Object.hasOwn(draft.values, field) &&
                        (value !== '' ||
                            required ||
                            record?.fields.some(({ name }) => name === field))
                            ? bibtexFieldError(field, value)
                            : undefined;
                    const description = error ?? rule?.hint;
                    const descriptionId = `${fieldId}-${field}`;
                    const inputProps = {
                        required,
                        value,
                        placeholder: rule?.example,
                        'aria-invalid': Boolean(error),
                        'aria-describedby': description
                            ? descriptionId
                            : undefined,
                        onChange: (
                            event: ChangeEvent<
                                HTMLInputElement | HTMLTextAreaElement
                            >,
                        ) => {
                            const nextValue = event.target.value;
                            if (rule?.digits && /[^0-9]/.test(nextValue))
                                return;
                            updateDraft({
                                values: { ...draft.values, [field]: nextValue },
                            });
                        },
                    };

                    return (
                        <div
                            key={field}
                            className={`grid min-w-0 content-start gap-1.5 ${field === 'title' ? 'sm:col-span-2' : ''}`}
                        >
                            <label className="grid gap-1.5 text-sm font-medium">
                                <span>
                                    {rule ? `${rule.label} (${field})` : field}
                                    {required && ' *'}
                                </span>
                                {rule?.pattern || rule?.format ? (
                                    <Input
                                        {...inputProps}
                                        type="text"
                                        inputMode={
                                            rule.digits
                                                ? 'numeric'
                                                : field === 'url'
                                                  ? 'url'
                                                  : undefined
                                        }
                                    />
                                ) : (
                                    <textarea
                                        {...inputProps}
                                        rows={field === 'title' ? 2 : 1}
                                        className="min-h-9 w-full resize-y rounded-md border border-input bg-background px-3 py-1.5 text-base shadow-xs outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 aria-invalid:border-destructive md:text-sm"
                                    />
                                )}
                            </label>
                            {description && (
                                <span
                                    id={descriptionId}
                                    className={`text-xs ${error ? 'text-destructive' : 'text-muted-foreground'}`}
                                >
                                    {description}
                                </span>
                            )}
                            {correction && (
                                <FieldCorrection
                                    correction={correction}
                                    field={field}
                                />
                            )}
                        </div>
                    );
                })}
            </div>
            <div className="border-t pt-3">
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
