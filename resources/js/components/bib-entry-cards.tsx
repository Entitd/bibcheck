import { FileText, Plus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import type { BibtexRecord } from '@/lib/bibtex-records';

type Props = {
    records: BibtexRecord[];
    selected: number | null;
    onSelect: (index: number | null) => void;
};

export default function BibEntryCards({ records, selected, onSelect }: Props) {
    return (
        <div className="flex min-h-0 min-w-0 shrink-0 flex-col border-b bg-muted/25 p-2 min-[1500px]:border-r min-[1500px]:border-b-0">
            <Button
                variant="outline"
                size="sm"
                className="w-full shrink-0 justify-start aria-pressed:border-primary aria-pressed:bg-secondary"
                aria-pressed={selected === null}
                onClick={() => onSelect(null)}
            >
                <Plus />
                Новая запись
            </Button>
            {records.length > 0 && (
                <ul
                    aria-label="Записи BibTeX"
                    className="mt-1.5 flex gap-1.5 overflow-auto p-0.5 min-[1500px]:min-h-0 min-[1500px]:flex-col"
                >
                    {records.map((record, index) => {
                        const title = record.fields.find(
                            ({ name }) => name === 'title',
                        )?.value;

                        return (
                            <li
                                key={index}
                                className="w-44 shrink-0 min-[1500px]:w-full"
                            >
                                <button
                                    type="button"
                                    aria-pressed={selected === index}
                                    title={title || record.key}
                                    className="flex w-full items-start gap-2 rounded-md border border-transparent px-2 py-1.5 text-left outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring aria-pressed:border-border aria-pressed:bg-secondary"
                                    onClick={() => onSelect(index)}
                                >
                                    <FileText className="mt-0.5 size-4 shrink-0 text-primary" />
                                    <span className="min-w-0">
                                        <span className="block truncate text-sm font-medium">
                                            {title || record.key}
                                        </span>
                                        <span className="mt-0.5 block truncate font-mono text-xs text-muted-foreground">
                                            @{record.type} · {record.key}
                                        </span>
                                    </span>
                                </button>
                            </li>
                        );
                    })}
                </ul>
            )}
        </div>
    );
}
