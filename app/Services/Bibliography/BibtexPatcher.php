<?php

namespace App\Services\Bibliography;

use Illuminate\Validation\ValidationException;

class BibtexPatcher
{
    /** Replace only the requested value, preserving other entries, macros and comments. */
    public function replace(string $content, string $key, string $field, string $value): string
    {
        preg_match_all('/^\h*@[a-z]+\s*\{\s*'.preg_quote($key, '/').'\s*,/mi', $content, $headers, PREG_OFFSET_CAPTURE);
        if (count($headers[0]) !== 1) {
            throw ValidationException::withMessages(['entry' => 'Не удалось однозначно найти запись.']);
        }
        [$header, $offset] = $headers[0][0];
        $start = $offset + strlen($header);
        $position = $start;
        $length = strlen($content);
        while ($position < $length) {
            while ($position < $length && (ctype_space($content[$position]) || $content[$position] === ',')) {
                $position++;
            }
            if (($content[$position] ?? '') === '%') {
                $position = strpos($content, "\n", $position) ?: $length;

                continue;
            }
            if (($content[$position] ?? '') === '}') {
                break;
            }
            if (! preg_match('/\G([a-z][a-z0-9_-]*)\s*=\s*/i', $content, $match, 0, $position)) {
                throw ValidationException::withMessages(['entry' => 'Исправьте синтаксис записи перед применением подсказок.']);
            }
            $position += strlen($match[0]);
            $valueStart = $position;
            $valueEnd = $position;
            $depth = 0;
            $quoted = false;
            for (; $position < $length; $position++) {
                $char = $content[$position];
                if ($char === '%' && $depth === 0 && ! $quoted) {
                    $position = strpos($content, "\n", $position) ?: $length;

                    continue;
                }
                if ($char === '\\') {
                    $position++;
                    $valueEnd = $position + 1;

                    continue;
                }
                if ($char === '"' && $depth === 0) {
                    $quoted = ! $quoted;
                }
                if (! $quoted) {
                    if ($char === '{') {
                        $depth++;
                    }
                    if (($char === ',' || $char === '}') && $depth === 0) {
                        break;
                    }
                    if ($char === '}') {
                        $depth--;
                    }
                }
                if (! ctype_space($char) || $depth > 0 || $quoted) {
                    $valueEnd = $position + 1;
                }
            }
            if ($depth !== 0 || $quoted || $position >= $length) {
                throw ValidationException::withMessages(['entry' => 'Исправьте незакрытое значение поля.']);
            }
            if (strtolower($match[1]) === $field) {
                return substr_replace($content, $this->value($value), $valueStart, $valueEnd - $valueStart);
            }
        }

        if (($content[$position] ?? null) !== '}') {
            throw ValidationException::withMessages(['entry' => 'Запись не закрыта.']);
        }

        return substr_replace($content, "\n  ".$field.' = '.$this->value($value).',', $start, 0);
    }

    private function value(string $value): string
    {
        return '{'.strtr(str_replace(["\r", "\n"], ' ', $value), ['\\' => '\\textbackslash{}', '{' => '\\lbrace{}', '}' => '\\rbrace{}']).'}';
    }
}
