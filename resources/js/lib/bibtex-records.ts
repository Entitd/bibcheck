type Span = { start: number; end: number };

type RecordField = Span & { name: string; value: string };

export type BibtexRecord = Span & {
    type: string;
    typeSpan: Span;
    key: string;
    keySpan: Span;
    fields: RecordField[];
    trailingComma: boolean;
};

const identifier = /[a-z0-9_-]+/iy;
const citationKey = /[^\s,{}()%]+/y;

function skipTrivia(source: string, start: number) {
    const trivia = /(?:\s|%[^\r\n]*)*/y;
    trivia.lastIndex = start;
    return start + (trivia.exec(source)?.[0].length ?? 0);
}

function readToken(source: string, pattern: RegExp, start: number) {
    pattern.lastIndex = start;
    const value = pattern.exec(source)?.[0];
    return value ? { start, end: start + value.length, value } : null;
}

function readLiteral(source: string, start: number) {
    const opener = source[start];
    let depth = opener === '{' ? 1 : 0;

    for (let position = start + 1; position < source.length; position += 1) {
        const char = source[position];
        if (char === '\\') {
            position += 1;
        } else if (char === '{') {
            depth += 1;
        } else if (char === '}') {
            depth -= 1;
            if (depth < 0) return null;
            if (depth === 0 && opener === '{') return position + 1;
        } else if (char === '"' && opener === '"' && depth === 0) {
            return position + 1;
        }
    }

    return null;
}

function readValue(
    source: string,
    start: number,
): (Span & { value: string }) | null {
    let position = start;
    let literalContent: string | undefined;
    while (true) {
        const isLiteral = source[position] === '{' || source[position] === '"';
        const end = isLiteral
            ? readLiteral(source, position)
            : readToken(source, identifier, position)?.end;
        if (end == null) return null;

        if (position === start && isLiteral) {
            literalContent = source.slice(start + 1, end - 1);
        }

        position = skipTrivia(source, end);
        if (source[position] !== '#') {
            return {
                start,
                end,
                value: literalContent ?? source.slice(start, end),
            };
        }

        literalContent = undefined;
        position = skipTrivia(source, position + 1);
    }
}

export function parseBibtexRecords(source: string): BibtexRecord[] | null {
    const records: BibtexRecord[] = [];
    let start = skipTrivia(source, 0);

    while (start < source.length) {
        if (source[start] !== '@') return null;
        const typeSpan = readToken(
            source,
            identifier,
            skipTrivia(source, start + 1),
        );
        if (!typeSpan) return null;

        const type = typeSpan.value.toLowerCase();
        const open = skipTrivia(source, typeSpan.end);
        if (source[open] !== '{' && source[open] !== '(') return null;
        const close = source[open] === '{' ? '}' : ')';
        let position = skipTrivia(source, open + 1);

        if (type === 'comment' && close === '}') {
            const end = readLiteral(source, open);
            if (end == null) return null;
            start = skipTrivia(source, end);
            continue;
        }

        if (type === 'string' || type === 'preamble') {
            if (type === 'string') {
                const name = readToken(source, identifier, position);
                if (!name) return null;
                position = skipTrivia(source, name.end);
                if (source[position] !== '=') return null;
                position = skipTrivia(source, position + 1);
            }
            const value = readValue(source, position);
            if (!value) return null;
            position = skipTrivia(source, value.end);
            if (source[position] === ',')
                position = skipTrivia(source, position + 1);
            if (source[position] !== close) return null;
            start = skipTrivia(source, position + 1);
            continue;
        }

        if (type === 'comment') return null;
        const keySpan = readToken(source, citationKey, position);
        if (!keySpan) return null;
        position = skipTrivia(source, keySpan.end);
        if (source[position] !== ',') return null;

        const fields: RecordField[] = [];
        const names = new Set<string>();
        let trailingComma = true;
        position = skipTrivia(source, position + 1);
        while (position < source.length && source[position] !== close) {
            const field = readToken(source, identifier, position);
            if (!field) return null;

            const name = field.value.toLowerCase();
            if (names.has(name)) return null;
            names.add(name);

            position = skipTrivia(source, field.end);
            if (source[position] !== '=') return null;
            const value = readValue(source, skipTrivia(source, position + 1));
            if (!value) return null;
            fields.push({ ...value, name });

            position = skipTrivia(source, value.end);
            trailingComma = source[position] === ',';
            if (!trailingComma && source[position] !== close) return null;
            if (trailingComma) position = skipTrivia(source, position + 1);
        }

        if (source[position] !== close) return null;
        const end = position + 1;
        records.push({
            start,
            end,
            type,
            typeSpan,
            key: keySpan.value,
            keySpan,
            fields,
            trailingComma,
        });
        start = skipTrivia(source, end);
    }

    return records;
}

export type BibtexRecordDraft = {
    type: string;
    key: string;
    values: Record<string, string>;
};

export function writeBibtexRecord(
    source: string,
    record: BibtexRecord | undefined,
    { type, key, values }: BibtexRecordDraft,
) {
    for (const [name, value] of Object.entries(values)) {
        if (
            record?.fields.some(
                (field) => field.name === name && field.value === value,
            )
        )
            continue;
        const literal = `{${value}}`;
        if (readLiteral(literal, 0) !== literal.length) return null;
    }

    const eol = source.match(/\r\n|\n|\r/)?.[0] ?? '\n';
    const newFields = Object.entries(values)
        .filter(
            ([name]) => !record?.fields.some((field) => field.name === name),
        )
        .map(([name, value]) => `  ${name} = {${value}}`);

    if (!record) {
        const entry = `@${type}{${key},${eol}${newFields.join(`,${eol}`)}${newFields.length ? eol : ''}}`;
        const separator = source
            ? eol.repeat(source.endsWith(eol) ? 1 : 2)
            : '';
        return source + separator + entry + eol;
    }

    const changes: (Span & { text: string })[] = [];
    if (type !== record.type) changes.push({ ...record.typeSpan, text: type });
    if (key !== record.key) changes.push({ ...record.keySpan, text: key });
    for (const field of record.fields) {
        const value = Object.hasOwn(values, field.name)
            ? values[field.name]
            : field.value;
        if (value !== field.value)
            changes.push({ ...field, text: `{${value}}` });
    }
    if (newFields.length) {
        const close = record.end - 1;
        changes.push({
            start: close,
            end: close,
            text: `${eol}${newFields.join(`,${eol}`)}${eol}`,
        });
        const lastField = record.fields.at(-1);
        if (!record.trailingComma && lastField) {
            changes.push({
                start: lastField.end,
                end: lastField.end,
                text: ',',
            });
        }
    }

    return changes
        .sort((a, b) => b.start - a.start || b.end - a.end)
        .reduce(
            (text, change) =>
                text.slice(0, change.start) +
                change.text +
                text.slice(change.end),
            source,
        );
}

/** Transfer changed snapshot records only when their live text still matches the previous snapshot. */
export function applyBibtexRecordChanges(
    source: string,
    previous: string,
    edited: string,
): string | null {
    if (source === previous) return edited;

    const currentRecords = parseBibtexRecords(source);
    const previousRecords = parseBibtexRecords(previous);
    const editedRecords = parseBibtexRecords(edited);
    if (
        !currentRecords ||
        !previousRecords ||
        !editedRecords ||
        previousRecords.length !== editedRecords.length
    ) {
        return null;
    }

    const currentByKey = new Map(
        currentRecords.map((record) => [record.key, record]),
    );
    const editedByKey = new Map(
        editedRecords.map((record) => [record.key, record]),
    );
    if (
        currentByKey.size !== currentRecords.length ||
        editedByKey.size !== editedRecords.length ||
        new Set(previousRecords.map((record) => record.key)).size !==
            previousRecords.length
    ) {
        return null;
    }

    const replacements: { start: number; end: number; text: string }[] = [];
    for (const record of previousRecords) {
        const updated = editedByKey.get(record.key);
        if (!updated) return null;

        const before = previous.slice(record.start, record.end);
        const after = edited.slice(updated.start, updated.end);
        if (before === after) continue;

        const current = currentByKey.get(record.key);
        if (!current || source.slice(current.start, current.end) !== before) {
            return null;
        }
        replacements.push({
            start: current.start,
            end: current.end,
            text: after,
        });
    }

    return replacements
        .sort((a, b) => b.start - a.start)
        .reduce(
            (text, change) =>
                text.slice(0, change.start) +
                change.text +
                text.slice(change.end),
            source,
        );
}
