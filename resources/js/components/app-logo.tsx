import { FileText } from 'lucide-react';

export default function AppLogo() {
    return (
        <div className="flex items-center gap-3 whitespace-nowrap">
            <div className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-primary text-primary-foreground">
                <FileText className="size-5" />
            </div>
            <div className="group-data-[collapsible=icon]:hidden">
                <div className="text-sm font-semibold text-foreground">
                    BIBCHECK
                </div>
                <div className="text-xs text-muted-foreground">
                    Редактор и проверка
                </div>
            </div>
        </div>
    );
}
