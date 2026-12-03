import { usePage } from '@inertiajs/react';
import { useState } from 'react';
import { AppContent } from '@/components/app-content';
import { AppShell } from '@/components/app-shell';
import { AppSidebar } from '@/components/app-sidebar';
import { AppSidebarHeader } from '@/components/app-sidebar-header';
import { BibEditorHelp } from '@/components/bib-editor-help';
import type { AppLayoutProps } from '@/types';

export default function AppSidebarLayout({
    children,
    breadcrumbs = [],
    editorActions,
    headerActions,
}: AppLayoutProps) {
    const isBibEditor = usePage().component === 'bib/editor';
    const [helpOpen, setHelpOpen] = useState(false);

    return (
        <AppShell variant="sidebar">
            <AppSidebar
                editorActions={editorActions}
                onOpenHelp={isBibEditor ? () => setHelpOpen(true) : undefined}
            />
            <AppContent variant="sidebar" className="overflow-x-hidden">
                {!isBibEditor && (
                    <AppSidebarHeader
                        breadcrumbs={breadcrumbs}
                        actions={headerActions}
                    />
                )}
                {children}
            </AppContent>
            {isBibEditor && (
                <BibEditorHelp open={helpOpen} onOpenChange={setHelpOpen} />
            )}
        </AppShell>
    );
}
