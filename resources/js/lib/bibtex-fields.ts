import fields from '../../data/bibtex-fields.json';

type BibtexFieldRule = {
    label: string;
    pattern?: string;
    format?: 'date' | 'day' | 'isbn' | 'issn' | 'year';
    digits?: boolean;
    hint?: string;
    example?: string;
};

const fieldRules: Record<string, BibtexFieldRule> = fields as Record<
    string,
    BibtexFieldRule
>;

export function bibtexFieldRule(field: string): BibtexFieldRule | undefined {
    return Object.hasOwn(fieldRules, field) ? fieldRules[field] : undefined;
}

function calendarDate(value: string, requireDay = false) {
    const parts = /^([0-9]{4})(?:-([0-9]{2})(?:-([0-9]{2}))?)?$/.exec(value);
    if (!parts || (requireDay && parts[3] === undefined)) return false;

    const year = Number(parts[1]);
    const month = Number(parts[2] ?? 1);
    const day = Number(parts[3] ?? 1);
    const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
    const monthLengths = [
        31,
        leap ? 29 : 28,
        31,
        30,
        31,
        30,
        31,
        31,
        30,
        31,
        30,
        31,
    ];

    return year > 0 && day > 0 && day <= (monthLengths[month - 1] ?? 0);
}

function isbn(value: string) {
    const digits = value.replace(/[\s-]/g, '').toUpperCase();
    if (/^[0-9]{9}[0-9X]$/.test(digits)) {
        return (
            Array.from(digits).reduce(
                (sum, digit, index) =>
                    sum + (digit === 'X' ? 10 : Number(digit)) * (10 - index),
                0,
            ) %
                11 ===
            0
        );
    }

    return (
        /^97[89][0-9]{10}$/.test(digits) &&
        Array.from(digits).reduce(
            (sum, digit, index) => sum + Number(digit) * (index % 2 ? 3 : 1),
            0,
        ) %
            10 ===
            0
    );
}

function issn(value: string) {
    if (!/^[0-9]{4}-?[0-9]{3}[0-9X]$/i.test(value)) return false;

    return (
        Array.from(value.replace('-', '').toUpperCase()).reduce(
            (sum, digit, index) =>
                sum + (digit === 'X' ? 10 : Number(digit)) * (8 - index),
            0,
        ) %
            11 ===
        0
    );
}

export function bibtexFieldError(
    field: string,
    rawValue: string,
): string | undefined {
    const value = rawValue.trim();
    const rule = bibtexFieldRule(field);
    const label = rule ? `«${rule.label}» (${field})` : `«${field}»`;
    if (!value) return `Заполните поле ${label}.`;
    if (!rule) return;

    let valid: boolean;
    switch (rule.format) {
        case 'date': {
            const dates = value.split('/');
            valid =
                dates.length <= 2 && dates.every((date) => calendarDate(date));
            break;
        }
        case 'day':
            valid = calendarDate(value, true);
            break;
        case 'year':
            valid =
                /^[0-9]+$/.test(value) &&
                Number(value) >= 1 &&
                Number(value) <= new Date().getFullYear();
            break;
        case 'isbn':
            valid = isbn(value);
            break;
        case 'issn':
            valid = issn(value);
            break;
        default:
            valid =
                !rule.pattern ||
                new RegExp(`^(?:${rule.pattern})$`, 'iu').test(value);
    }

    return valid ? undefined : `Поле ${label}. ${rule.hint}.`;
}
