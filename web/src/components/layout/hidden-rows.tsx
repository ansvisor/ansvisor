'use client';

import { useId, useState } from 'react';
import { useTranslations } from 'next-intl';
import { ChevronDown, Eye, EyeOff } from 'lucide-react';
import { Link } from '@/i18n/navigation';
import { useMenuLayout } from '@/components/providers/menu-layout-provider';
import { showRow } from '@/lib/menu-layout';
import { cn } from '@/lib/utils';
import { useConnectAiAppsStore } from '@/stores/use-connect-ai-apps-store';
import type { ArrangedRow } from './use-arranged-menu';

/**
 * The one button for what the person hid, above the foot's rows: it lists
 * each hidden row, which opens from here as before, with an eye that puts it
 * back. Not there while nothing is hidden.
 */
export function HiddenRows({
  rows,
  mobile = false,
  onNavigate,
}: {
  rows: readonly ArrangedRow[];
  /** The phone's roomier rows. */
  mobile?: boolean;
  onNavigate?: () => void;
}) {
  const t = useTranslations('nav.arrange');
  const { layout, change } = useMenuLayout();
  const openMcp = useConnectAiAppsStore((s) => s.setOpen);
  const [open, setOpen] = useState(false);
  const listId = useId();
  if (rows.length === 0) return null;
  const size = mobile ? 'px-3 py-2 text-sm' : 'px-2 py-1.5 text-[13px]';
  const row =
    'flex w-full min-w-0 items-center gap-3 rounded-md text-start font-medium text-muted-foreground outline-none hover:bg-sidebar-accent hover:text-sidebar-accent-foreground focus-visible:ring-2 focus-visible:ring-ring/50';
  return (
    <div data-slot="hidden-rows">
      <button
        type="button"
        data-nav-item="link"
        data-action="menu.hidden"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        onClick={() => setOpen(!open)}
        className={cn(row, size, 'min-h-8')}
      >
        <EyeOff className="size-4 shrink-0" aria-hidden />
        <span className="flex-1 truncate">{t('hidden')}</span>
        <span className="text-xs tabular-nums">{rows.length}</span>
        <ChevronDown
          aria-hidden
          className={cn('size-3.5 shrink-0', !open && '-rotate-90 rtl:rotate-90')}
        />
      </button>
      {open && (
        <div id={listId} className="mt-1 mb-1 rounded-lg border border-dashed p-1">
          <ul className="max-h-64 overflow-y-auto">
            {rows.map(({ id, href, label, area, Icon, pages }) => {
              const body = (
                <>
                  <Icon className="size-4 shrink-0" aria-hidden />
                  <span className="min-w-0 truncate" title={area ? `${area} › ${label}` : label}>
                    {label}
                    {area && <span className="ms-1.5 text-[11px] font-normal">{area}</span>}
                  </span>
                </>
              );
              return (
                <li key={id}>
                  <div className="flex items-center">
                    {pages ? (
                      // A group: what it holds is listed under it.
                      <div
                        className={cn(size, 'flex min-w-0 flex-1 items-center gap-2 font-medium')}
                      >
                        {body}
                      </div>
                    ) : href ? (
                      <Link
                        href={href}
                        prefetch={false}
                        data-nav-item="link"
                        onClick={onNavigate}
                        className={cn(row, size, 'flex-1 gap-2')}
                      >
                        {body}
                      </Link>
                    ) : (
                      // MCP is a window, not a page.
                      <button
                        type="button"
                        data-nav-item="link"
                        onClick={() => {
                          onNavigate?.();
                          openMcp(true);
                        }}
                        className={cn(row, size, 'flex-1 gap-2')}
                      >
                        {body}
                      </button>
                    )}
                    <button
                      type="button"
                      data-action="menu.show"
                      title={t('show')}
                      aria-label={t('showRow', { label })}
                      onClick={() => change(showRow(layout, id), t('shownNow', { label }))}
                      className="flex size-7 shrink-0 items-center justify-center rounded-md text-muted-foreground outline-none hover:bg-sidebar-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50"
                    >
                      <Eye className="size-4" aria-hidden />
                    </button>
                  </div>
                  {pages && pages.length > 0 && (
                    <ul className="ms-4 border-s ps-1">
                      {pages.map((page) => (
                        <li key={page.id}>
                          <Link
                            href={page.href!}
                            prefetch={false}
                            data-nav-item="link"
                            onClick={onNavigate}
                            className={cn(row, size, 'gap-2')}
                          >
                            <page.Icon className="size-4 shrink-0" aria-hidden />
                            <span className="min-w-0 truncate" title={page.label}>
                              {page.label}
                            </span>
                          </Link>
                        </li>
                      ))}
                    </ul>
                  )}
                </li>
              );
            })}
          </ul>
          <button
            type="button"
            data-action="menu.show_all"
            onClick={() => change({ ...layout, hidden: [] }, t('allShownNow'))}
            className="w-full rounded-md px-2 py-1 text-center text-xs font-medium outline-none hover:bg-sidebar-accent focus-visible:ring-2 focus-visible:ring-ring/50"
          >
            {t('showAll')}
          </button>
        </div>
      )}
    </div>
  );
}
