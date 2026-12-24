'use client';

import { useMemo, useState } from 'react';
import { useTranslations } from 'next-intl';
import { ArrowUpRight, Plus, Search } from 'lucide-react';
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from '@/components/ui/popover';
import { dashboardNav } from '@/config/dashboard';
import {
  getDashboardNavGroupLabel,
  getDashboardNavLabel,
  visibleNavChildren,
  visibleNavGroups,
} from '@/lib/dashboard-navigation';
import { isEcommerceBrand } from '@/lib/brand-visibility';
import {
  findWorkspacePages,
  workspacePageGroups,
  type WorkspacePage,
  type WorkspacePageGroup,
} from '@/lib/chat/workspace-pages';
import { useChatAgentic } from '@/components/providers/chat-agentic-provider';
import { useAdsEnabled } from '@/components/providers/ads-provider';
import { useHiddenMenuSections } from '@/components/providers/menu-access-provider';
import { useSettingsNav } from '@/components/settings/settings-nav';
import { useFeatureGate } from '@/hooks/use-feature-gate';
import { useBrandStore } from '@/stores/use-brand-store';
import { useChatRange, useChatRangeStore } from '../range/use-chat-range';

/**
 * The pages this person's menu shows, as the picker lists them: the left
 * menu's (same gates as the sidebar: menu access, plan, brand, Ads), then
 * Settings' sections as its own menu lists them.
 */
export function useWorkspacePages(): WorkspacePageGroup[] {
  const t = useTranslations('nav');
  const tPicker = useTranslations('chatPagePicker');
  const chatAgentic = useChatAgentic();
  const { canUse } = useFeatureGate();
  const hiddenSections = useHiddenMenuSections();
  const ads = useAdsEnabled();
  const activeBrand = useBrandStore((s) => s.brands.find((b) => b.id === s.activeBrandId) ?? null);
  const settings = useSettingsNav();
  const ecommerce = isEcommerceBrand(activeBrand);
  return useMemo(() => {
    const brandPrefs = { ecommerce };
    const gates = { brandPrefs, canUse, chatAgentic };
    const groups = workspacePageGroups(
      visibleNavGroups(dashboardNav, brandPrefs, hiddenSections, chatAgentic, canUse, ads),
      {
        childrenOf: (item) => visibleNavChildren(item, hiddenSections, gates),
        label: (title) => getDashboardNavLabel(title, t),
        groupLabel: (title) => getDashboardNavGroupLabel(title, t),
      },
    );
    const settingsPages = settings.flatMap((group) =>
      group.items.map((item) => ({ href: `/dashboard/settings/${item.id}`, label: item.label })),
    );
    if (settingsPages.length > 0) {
      groups.push({ key: 'settings', label: tPicker('settings'), pages: settingsPages });
    }
    return groups;
  }, [ecommerce, canUse, chatAgentic, hiddenSections, ads, settings, t, tPicker]);
}

/**
 * "Add workspace page" beside Chat's date range (the owner's request of
 * 2026-12-05, option A): a dashed chip that opens the pages on this
 * person's menu, with a search. A pick puts the page in the box as a chip,
 * and Chat reads that page's data with the message, as it does beside the
 * page. Hidden once a page is in the box: its chip's × takes it out. With
 * `onOpen` (the side panel on for this person), each row also has "Open
 * with Chat": the page opens, with this chat beside it in the panel.
 */
export function WorkspacePagePicker({
  onPick,
  onOpen,
  disabled = false,
}: {
  onPick: (page: WorkspacePage) => void;
  onOpen?: (page: WorkspacePage) => void;
  disabled?: boolean;
}) {
  const t = useTranslations('chatPagePicker');
  const groups = useWorkspacePages();
  // Shown with the date range chip before it, not ahead of it: that chip waits
  // for the person's range, so this one does too and nothing moves (owner, 12-05).
  useChatRange();
  const rangeRead = useChatRangeStore((store) => store.state !== undefined);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const found = findWorkspacePages(groups, query);
  const first = found[0]?.pages[0];
  if (!rangeRead || groups.length === 0) return null;
  const pick = (page: WorkspacePage, then: (page: WorkspacePage) => void = onPick) => {
    setOpen(false);
    setQuery('');
    then(page);
  };
  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) setQuery('');
      }}
    >
      <PopoverTrigger
        data-action="composer.addWorkspacePage"
        disabled={disabled}
        title={t('title')}
        className="inline-flex h-[22px] items-center gap-1 rounded-[7px] border border-dashed px-[7px] text-[11.5px] whitespace-nowrap text-muted-foreground hover:bg-muted hover:text-foreground disabled:opacity-50 aria-expanded:bg-muted"
      >
        <Plus className="size-3 shrink-0" aria-hidden />
        {t('add')}
      </PopoverTrigger>
      <PopoverContent
        side="top"
        align="start"
        data-slot="workspace-page-picker"
        className="w-[min(20rem,calc(100vw-2rem))] gap-0 p-0"
      >
        <PopoverTitle className="sr-only">{t('add')}</PopoverTitle>
        <div className="flex items-center gap-2 border-b px-3 py-2">
          <Search className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
          <input
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && first) {
                e.preventDefault();
                pick(first);
              }
            }}
            placeholder={t('search')}
            aria-label={t('search')}
            className="w-full bg-transparent text-[13px] outline-none placeholder:text-muted-foreground"
          />
        </div>
        <div className="max-h-[min(22rem,50vh)] overflow-y-auto p-1">
          {found.length === 0 ? (
            <p className="px-2 py-3 text-[13px] text-muted-foreground">{t('none')}</p>
          ) : (
            found.map((group) => (
              <div key={group.key} role="group" aria-label={group.label || undefined}>
                {group.label && (
                  <div className="px-2 pt-2 pb-1 text-[10.5px] font-medium tracking-wider text-muted-foreground uppercase">
                    {group.label}
                  </div>
                )}
                {group.pages.map((page) => (
                  <div
                    key={`${group.key}:${page.href}`}
                    className="group/page flex items-center gap-1 rounded-md hover:bg-muted focus-within:bg-muted"
                  >
                    <button
                      type="button"
                      data-action="composer.pickWorkspacePage"
                      data-href={page.href}
                      onClick={() => pick(page)}
                      title={t('chatHere')}
                      className="min-w-0 flex-1 truncate px-2 py-1.5 text-start text-[13px] focus-visible:outline-none"
                    >
                      {page.label}
                    </button>
                    {onOpen && (
                      <button
                        type="button"
                        data-action="composer.openWorkspacePage"
                        data-href={page.href}
                        onClick={() => pick(page, onOpen)}
                        aria-label={t('openWithChatLabel', { page: page.label })}
                        className="me-1 inline-flex shrink-0 items-center gap-0.5 rounded-[6px] border bg-background px-1.5 py-0.5 text-[11.5px] whitespace-nowrap text-muted-foreground hover:text-foreground focus-visible:opacity-100 focus-visible:outline-none sm:opacity-0 sm:group-hover/page:opacity-100 sm:group-focus-within/page:opacity-100"
                      >
                        {t('openWithChat')}
                        <ArrowUpRight className="size-3" aria-hidden />
                      </button>
                    )}
                  </div>
                ))}
              </div>
            ))
          )}
        </div>
        <p className="border-t px-3 py-2 text-[11.5px] leading-snug text-muted-foreground">
          {t('note')}
        </p>
      </PopoverContent>
    </Popover>
  );
}
