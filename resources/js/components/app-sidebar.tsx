import { Link, router, usePage } from '@inertiajs/react';
import {
    FilePlus,
    LayoutGrid,
    ListChecks,
    Search,
    Upload,
    X,
} from 'lucide-react';
import { useState } from 'react';
import AppLogo from '@/components/app-logo';
import { NavMain } from '@/components/nav-main';
import { NavUser } from '@/components/nav-user';
import {
    Sidebar,
    SidebarContent,
    SidebarFooter,
    SidebarGroup,
    SidebarGroupLabel,
    SidebarHeader,
    SidebarMenu,
    SidebarMenuButton,
    SidebarMenuItem,
    SidebarSeparator,
    SidebarTrigger,
    useSidebar,
} from '@/components/ui/sidebar';
import type { AppLayoutProps, NavItem, User } from '@/types';

const adminNavItems: NavItem[] = [
    { title: 'Админка', href: '/admin', icon: LayoutGrid },
];

type PageProps = {
    auth: {
        user: User;
    };
    recentChecks?: {
        id: number;
        filename: string;
        formatted_date?: string;
        relative_time?: string;
        total_entries?: number;
        error_count?: number;
        warning_count?: number;
    }[];
};

export function AppSidebar({
    editorActions,
    onOpenHelp,
}: Pick<AppLayoutProps, 'editorActions'> & { onOpenHelp?: () => void }) {
    const { auth, recentChecks = [] } = usePage<PageProps>().props;
    const { setOpenMobile } = useSidebar();
    const [query, setQuery] = useState('');

    const filteredChecks = recentChecks.filter((check) =>
        check.filename.toLowerCase().includes(query.toLowerCase()),
    );

    return (
        <Sidebar collapsible="icon" variant="inset" expandOnHover>
            <SidebarHeader>
                <SidebarMenu className="flex-row items-center group-data-[collapsible=icon]:flex-col">
                    <SidebarMenuItem className="min-w-0 flex-1 group-data-[collapsible=icon]:flex-none">
                        <SidebarMenuButton
                            size="lg"
                            className="group-data-[collapsible=icon]:w-8 group-data-[collapsible=icon]:justify-center"
                            asChild
                        >
                            <Link
                                href="/"
                                prefetch
                                aria-label="BIBCHECK — главная"
                            >
                                <AppLogo />
                            </Link>
                        </SidebarMenuButton>
                    </SidebarMenuItem>
                    {editorActions && (
                        <SidebarMenuItem className="hidden shrink-0 group-data-[collapsible=icon]:hidden md:block">
                            <SidebarTrigger className="size-8 text-muted-foreground" />
                        </SidebarMenuItem>
                    )}
                </SidebarMenu>
            </SidebarHeader>

            <SidebarContent className="overflow-hidden">
                {auth.user.role === 'admin' && (
                    <>
                        <NavMain items={adminNavItems} />
                        <SidebarSeparator />
                    </>
                )}
                {editorActions && (
                    <SidebarGroup className="px-2 py-0">
                        <SidebarMenu>
                            <SidebarMenuItem>
                                <SidebarMenuButton
                                    type="button"
                                    aria-label="Загрузить файл"
                                    tooltip="Загрузить файл"
                                    variant="outline"
                                    onClick={() => {
                                        editorActions.onUpload();
                                        setOpenMobile(false);
                                    }}
                                >
                                    <Upload />
                                    <span>Загрузить файл</span>
                                </SidebarMenuButton>
                            </SidebarMenuItem>
                            <SidebarMenuItem>
                                <SidebarMenuButton
                                    type="button"
                                    aria-label="Новый .bib"
                                    tooltip="Новый .bib"
                                    variant="outline"
                                    onClick={() => {
                                        setOpenMobile(false);
                                        editorActions.onNewCheck();
                                    }}
                                >
                                    <FilePlus />
                                    <span>Новый .bib</span>
                                </SidebarMenuButton>
                            </SidebarMenuItem>
                        </SidebarMenu>
                    </SidebarGroup>
                )}
                <SidebarGroup className="min-h-0 flex-1 overflow-hidden px-2 pt-0">
                    <SidebarGroupLabel className="shrink-0">
                        История проверок
                    </SidebarGroupLabel>
                    <div className="grid shrink-0 grid-rows-[1fr] opacity-100 transition-[grid-template-rows,opacity] duration-300 ease-out group-data-[collapsible=icon]:invisible group-data-[collapsible=icon]:grid-rows-[0fr] group-data-[collapsible=icon]:opacity-0 motion-reduce:transition-none">
                        <div className="min-h-0 overflow-hidden">
                            <label className="relative block px-2 pb-2">
                                <Search className="pointer-events-none absolute top-4 left-4 h-3.5 w-3.5 -translate-y-1/2 text-sidebar-foreground/60" />
                                <input
                                    value={query}
                                    onChange={(event) =>
                                        setQuery(event.target.value)
                                    }
                                    placeholder="Найти проверку"
                                    className="h-8 w-full rounded-md border border-input bg-background py-1 pr-2 pl-8 text-xs transition outline-none focus:border-ring"
                                />
                            </label>
                        </div>
                    </div>
                    <SidebarMenu className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
                        {filteredChecks.length ? (
                            filteredChecks.map((check) => (
                                <SidebarMenuItem
                                    key={check.id}
                                    className="shrink-0 rounded-md shadow-[inset_0_0_0_1px_var(--sidebar-border)] transition-shadow duration-300 group-data-[collapsible=icon]:shadow-none motion-reduce:transition-none"
                                >
                                    <SidebarMenuButton
                                        asChild
                                        tooltip={check.filename}
                                        className="overflow-visible after:absolute after:inset-0 after:rounded-md"
                                    >
                                        <Link
                                            href={`/check-history/${check.id}`}
                                        >
                                            <ListChecks />
                                            <span>{check.filename}</span>
                                        </Link>
                                    </SidebarMenuButton>
                                    <div className="grid grid-rows-[1fr] opacity-100 transition-[grid-template-rows,opacity] duration-300 ease-out group-data-[collapsible=icon]:invisible group-data-[collapsible=icon]:grid-rows-[0fr] group-data-[collapsible=icon]:opacity-0 motion-reduce:transition-none">
                                        <div className="min-h-0 overflow-hidden">
                                            <div className="px-2 pb-2 text-xs text-sidebar-foreground/70">
                                                <div className="truncate">
                                                    {check.relative_time ??
                                                        check.formatted_date}
                                                </div>
                                                <div className="mt-2 flex items-center justify-between gap-2 whitespace-nowrap">
                                                    <span>
                                                        {check.total_entries ??
                                                            0}{' '}
                                                        записей
                                                    </span>
                                                    <button
                                                        type="button"
                                                        onClick={() =>
                                                            router.delete(
                                                                `/api/check-history/${check.id}`,
                                                            )
                                                        }
                                                        className="relative z-10 inline-flex items-center gap-1 text-rose-600 transition hover:text-rose-700"
                                                    >
                                                        <X className="h-3 w-3" />
                                                        <span>Удалить</span>
                                                    </button>
                                                </div>
                                            </div>
                                        </div>
                                    </div>
                                </SidebarMenuItem>
                            ))
                        ) : (
                            <div className="truncate rounded-md border border-dashed border-sidebar-border px-3 py-4 text-xs text-sidebar-foreground/70 group-data-[collapsible=icon]:hidden">
                                История проверок пока пуста.
                            </div>
                        )}
                    </SidebarMenu>
                </SidebarGroup>
            </SidebarContent>

            <SidebarFooter>
                <NavUser onOpenHelp={onOpenHelp} />
            </SidebarFooter>
        </Sidebar>
    );
}
