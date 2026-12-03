<?php

namespace App\Services\Bibtex;

use App\Services\Bibliography\SourceNormalizer;

class FieldValidator
{
    public static function error(string $field, string $value): ?string
    {
        $rule = config('bibtex-fields.'.$field, []);
        $label = isset($rule['label']) ? "«{$rule['label']}» ($field)" : "«{$field}»";
        $value = trim($value);
        if ($value === '') {
            return "Заполните поле $label.";
        }

        $valid = match ($rule['format'] ?? null) {
            'date' => self::date($value),
            'day' => self::calendarDate($value, true),
            'year' => preg_match('/\A[0-9]+\z/', $value) === 1 && (int) $value >= 1 && (int) $value <= now()->year,
            'isbn' => (new SourceNormalizer)->isbn($value) !== null,
            'issn' => self::issn($value),
            default => ! isset($rule['pattern']) || preg_match('~\A(?:'.$rule['pattern'].')\z~iu', $value) === 1,
        };

        return $valid ? null : "Поле $label. {$rule['hint']}.";
    }

    private static function date(string $value): bool
    {
        $dates = explode('/', $value);

        if (count($dates) > 2) {
            return false;
        }
        foreach ($dates as $date) {
            if (! self::calendarDate($date)) {
                return false;
            }
        }

        return true;
    }

    private static function calendarDate(string $value, bool $requireDay = false): bool
    {
        if (! preg_match('/\A([0-9]{4})(?:-([0-9]{2})(?:-([0-9]{2}))?)?\z/', $value, $parts)) {
            return false;
        }

        return (! $requireDay || isset($parts[3]))
            && checkdate((int) ($parts[2] ?? 1), (int) ($parts[3] ?? 1), (int) $parts[1]);
    }

    private static function issn(string $value): bool
    {
        if (! preg_match('/\A[0-9]{4}-?[0-9]{3}[0-9X]\z/i', $value)) {
            return false;
        }

        $digits = str_replace('-', '', strtoupper($value));
        $sum = 0;
        foreach (str_split($digits) as $index => $digit) {
            $sum += ($digit === 'X' ? 10 : (int) $digit) * (8 - $index);
        }

        return $sum % 11 === 0;
    }
}
