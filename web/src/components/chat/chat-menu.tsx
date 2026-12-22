'use client';

import { Children, useEffect, useMemo, useState, type ReactNode } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { ArrowUpRight } from 'lucide-react';
import { Link, usePathname } from '@/i18n/navigation';
import { DotLegend } from '@/components/agentic/dot-legend';
import { NewPill } from '@/components/agentic/new-pill';
import { Skeleton } from '@/components/ui/skeleton';
import { countChatSchedules } from '@/lib/actions/chat-schedules';
import type { ChatListItem } from '@/lib/chat/conversations';
import { AT_WORK_ROWS, chatMenuLists, type DayGroup } from '@/lib/chat/menu-groups';
import { CHAT_SETTINGS_TABS } from '@/lib/chat/settings-tabs';
import { cn } from '@/lib/utils';
import { MENU_ACTIVE_ROW } from '@/components/layout/nav-item-classes';
import { intlLocaleOf } from '@/lib/format';
import { readAgentsSeen } from './agents/agents-seen';
import { ConnectionsMenu } from './connections/connections-menu';
import { useChatList, type ChatListStatus } from './chat-list-provider';
import { useChatActions } from './chat-actions';
import { ChatRowMenu } from './chat-menus';
import { ChatBrandScopeToggle } from './chat-brand-scope';
import { ChatRow } from './chat-row';
import { useChatSearch } from './chat-search';
import { MenuToggleIcon, shortcutLabel, useIsMac } from './chat-shortcuts';

/** The menu's sections the person folded, remembered in this browser. */
const SECTIONS_KEY = 'ansvisor.chatMenu.sections';
type Section = 'menu' | 'settings' | 'more' | 'atWork' | 'chats' | 'connections';

/**
 * As the menu opens: every section shown, but Connections' list (agentic
 * plan §6: closed by default), Settings' list and More's, closed until opened.
 */
const FOLDED: Record<Section, boolean> = {
  menu: false,
  settings: true,
  more: true,
  atWork: false,
  chats: false,
  connections: true,
};

/**
 * Settings' pages in Chat, the Settings page's tabs (CHAT_SETTINGS_TABS):
 * on one, Settings' list is open.
 */
const SETTINGS_PAGES: string[] = CHAT_SETTINGS_TABS.map((tab) => tab.href);

function readFolded(): Record<Section, boolean> {
  const none = FOLDED;
  try {
    const raw = JSON.parse(window.localStorage.getItem(SECTIONS_KEY) ?? '{}');
    if (typeof raw !== 'object' || !raw) return none;
    // Only today's sections: one since taken out (Governance) is dropped.
    return {
      ...none,
      ...Object.fromEntries(Object.entries(raw).filter(([section]) => section in FOLDED)),
    };
  } catch {
    return none;
  }
}

function saveFolded(folded: Record<Section, boolean>) {
  try {
    window.localStorage.setItem(SECTIONS_KEY, JSON.stringify(folded));
  } catch {
    // Private windows and full storage: it is only folded for this visit.
  }
}

/** The ▴ / ▾'s box: a section's FoldButton, and the arrow on Settings' row. */
const FOLD_ARROW =
  'flex size-[22px] items-center justify-center rounded-md text-[13px] text-foreground';

/** The ▴ / ▾ at a section's right: hides or shows the section. */
function FoldButton({
  folded,
  label,
  controls,
  action,
  onClick,
}: {
  folded: boolean;
  label: string;
  controls: string;
  action: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      data-action={action}
      aria-label={label}
      title={label}
      aria-expanded={!folded}
      aria-controls={controls}
      onClick={onClick}
      className={cn(
        FOLD_ARROW,
        'ms-auto outline-none hover:bg-sidebar-accent focus-visible:ring-[3px] focus-visible:ring-ring/50',
      )}
    >
      {folded ? '▾' : '▴'}
    </button>
  );
}

/** A section's small uppercase title, with its count and controls. */
function SectionHead({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div
      className={cn(
        'mx-2 mt-3 mb-1 flex items-center gap-1.5 text-[11px] tracking-[.4px] text-muted-foreground uppercase',
        className,
      )}
    >
      {children}
    </div>
  );
}

function Count({ value, title }: { value: number; title?: string }) {
  return (
    <span
      title={title}
      className="rounded-md bg-foreground/10 px-[5px] text-[10.5px] tracking-normal text-foreground/80 tabular-nums normal-case"
    >
      {value.toLocaleString('en-US')}
    </span>
  );
}

/** A menu row's look: 32px, its words at 8px. */
const MENU_ROW =
  'flex h-8 w-full items-center gap-2 rounded-lg px-2 text-[13px] leading-[18px] text-foreground/80 outline-none hover:bg-sidebar-accent focus-visible:ring-[3px] focus-visible:ring-ring/50';

/**
 * A menu item (Home, Inbox…): one 32px row; grey while it is the page shown.
 * In a row's list (Settings'), 28px and indented as Connections' list.
 */
function MenuItem({
  href,
  action,
  active,
  onNavigate,
  label,
  tip,
  sub = false,
  children,
}: {
  href: string;
  action: string;
  active: boolean;
  onNavigate?: () => void;
  /** Its name for a screen reader when the visible words and counts don't say it all. */
  label?: string;
  /** Its tooltip. */
  tip?: string;
  /** In the list under a row (Settings'). */
  sub?: boolean;
  children: ReactNode;
}) {
  return (
    <Link
      href={href}
      data-action={action}
      aria-label={label}
      title={tip}
      aria-current={active ? 'page' : undefined}
      onClick={onNavigate}
      className={cn(
        MENU_ROW,
        sub && 'h-7 ps-[23px] text-[12.5px] leading-[18px]',
        active && cn(MENU_ACTIVE_ROW, 'font-medium text-foreground'),
      )}
    >
      {children}
    </Link>
  );
}

/**
 * Settings in the menu (owner decision, 15 Nov 2026): a plain row that
 * shows or hides its list, only the menu's ▾ / ▴ on its right, as
 * Connections' row. Under it, General (Chat's Settings page), then what
 * was Governance: Activity, What Chat can do and Tool policy, the Settings
 * page's tabs, each marked while it is the page shown.
 */
function SettingsMenu({
  open,
  onToggle,
  pathname,
  onNavigate,
}: {
  open: boolean;
  onToggle: () => void;
  pathname: string;
  onNavigate?: () => void;
}) {
  const t = useTranslations('chatShell.menu');
  return (
    <div>
      <button
        type="button"
        data-action="chatMenu.toggleSettings"
        title={t('toggleSettings')}
        aria-expanded={open}
        aria-controls="chat-menu-settings"
        onClick={onToggle}
        className={MENU_ROW}
      >
        {t('settings')}
        <span aria-hidden className={cn(FOLD_ARROW, 'ms-auto')}>
          {open ? '▴' : '▾'}
        </span>
      </button>
      {open && (
        <div id="chat-menu-settings" className="flex flex-col gap-0.5 pt-0.5 pb-1">
          {CHAT_SETTINGS_TABS.map((tab) => (
            <MenuItem
              key={tab.id}
              sub
              href={tab.href}
              action={tab.menuAction}
              active={pathname === tab.href}
              onNavigate={onNavigate}
            >
              {t(tab.id)}
            </MenuItem>
          ))}
        </div>
      )}
    </div>
  );
}

/**
 * More in the menu (owner decision, 30 Nov 2026, the short menu's option
 * A): a muted row whose ▸ turns down while it shows the pages under it,
 * indented: Connections, Files and Scheduled. Closed until opened, open on
 * one of its pages and remembered as Settings' list is, so the chats start
 * higher. With no page under it to show, no row.
 */
export function MoreMenu({
  open,
  onToggle,
  children,
}: {
  open: boolean;
  onToggle: () => void;
  children?: ReactNode;
}) {
  const t = useTranslations('chatShell.menu');
  if (Children.toArray(children).length === 0) return null;
  return (
    <div>
      <button
        type="button"
        data-action="chatMenu.toggleMore"
        title={t('toggleMore')}
        aria-expanded={open}
        aria-controls="chat-menu-more"
        onClick={onToggle}
        className={cn(MENU_ROW, 'gap-1.5 text-muted-foreground hover:text-foreground')}
      >
        <span
          aria-hidden
          data-slot="more-chevron"
          className={cn(
            'flex w-2.5 shrink-0 justify-center text-[11px] transition-transform duration-150 motion-reduce:transition-none rtl:-scale-x-100',
            open && 'rotate-90 rtl:-rotate-90',
          )}
        >
          ▸
        </span>
        {t('more')}
      </button>
      {open && (
        <div id="chat-menu-more" className="flex flex-col gap-0.5 ps-4 pt-0.5 pb-1">
          {children}
        </div>
      )}
    </div>
  );
}

function groupLabel(
  group: DayGroup,
  t: ReturnType<typeof useTranslations>,
  now: Date,
  locale = 'en-US',
): string {
  if (group.kind !== 'calendar') return t(`groups.${group.kind}`);
  return group.month.toLocaleDateString(locale, {
    month: 'long',
    ...(group.month.getFullYear() === now.getFullYear() ? {} : { year: 'numeric' }),
  });
}

export interface ChatMenuViewProps {
  status: ChatListStatus;
  chats: ChatListItem[];
  total: number;
  /** The person's archived chats ("Archived · 2 ›"). */
  archived?: number;
  pathname: string;
  /** Whether the menu is shown: its toggle says Hide or Show. */
  open: boolean;
  onToggle: () => void;
  onNewChat: () => void;
  onRetry: () => void;
  /** After a link is followed: the drawer closes. */
  onNavigate?: () => void;
  /** Each row's ⋯ menu. */
  rowActions?: (chat: ChatListItem) => ReactNode;
  /** A day's Clear: deletes the person's own chats under it, after asking. */
  onClearGroup?: (chats: ChatListItem[], label: string) => void;
  now?: Date;
  /** The person's scheduled jobs that are on (W3-03): Scheduled's count. */
  scheduled?: number;
}

/**
 * The chat menu, top to bottom (CHAT-01 items 6, 9a; agentic update; mockup
 * CHAT-mockup-v2.html, the menu on every #s-… screen): the toggle and
 * "＋ New chat"; Menu (Home; Inbox, with its count and an amber dot while
 * something needs the person; Agents, with "New" until it is first opened
 * (governance mockup #cnav); Skills; Settings, a plain row whose list holds
 * General (Chat's Settings page), Activity, What Chat can do and Tool
 * policy (once Governance, the governance mockup's #cnav); More, whose
 * list holds Connections, Files and Scheduled, with the person's jobs on
 * (the short menu, option A, 30 Nov 2026)); Agents at work (needs you,
 * running, unread results: three rows, See all, Show less, the dots'
 * legend); Chats with its count, Search chats (typing lists the chats
 * whose title or messages match, in place of the days; Ctrl K opens the
 * palette under it), Pinned, then by day, and All chats and Archived at the
 * end. Items whose pages aren't built yet stay out. Sections fold, remembered in this
 * browser; Settings' list folds with the same ▴ / ▾, and More's with its ▸,
 * each closed until opened and open on one of its pages.
 */
export function ChatMenuView({
  status,
  chats,
  total,
  archived = 0,
  pathname,
  open,
  onToggle,
  onNewChat,
  onRetry,
  onNavigate,
  rowActions,
  onClearGroup,
  now: nowProp,
  scheduled = 0,
}: ChatMenuViewProps) {
  const t = useTranslations('chatShell.menu');
  const locale = intlLocaleOf(useLocale());
  const isMac = useIsMac();
  const [folded, setFolded] = useState<Record<Section, boolean>>(FOLDED);
  // Settings' list folds as the sections do, with one difference: open on
  // one of its pages, without remembering that, and otherwise as the person
  // left it, closed at first.
  const onSettingsPage = SETTINGS_PAGES.includes(pathname);
  const [settingsForPage, setSettingsForPage] = useState(onSettingsPage);
  const settingsOpen = settingsForPage || !folded.settings;
  // More's list, the same way: open on one of its pages, so that page's row shows.
  const onConnections = pathname === '/dashboard/chat/connections';
  const onFiles = pathname === '/dashboard/chat/files';
  const onScheduled = pathname.startsWith('/dashboard/chat/scheduled');
  const onMorePage = onConnections || onFiles || onScheduled;
  const [moreForPage, setMoreForPage] = useState(onMorePage);
  const moreOpen = moreForPage || !folded.more;
  const [allRuns, setAllRuns] = useState(false);
  const [query, setQuery] = useState('');
  const found = useChatSearch(query);
  const searching = query.trim() !== '';
  // The "New" pill beside Agents, until it is first opened in this browser.
  const [agentsNew, setAgentsNew] = useState(false);
  useEffect(() => {
    // Browser storage exists only after hydration.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setFolded(readFolded());
    setAgentsNew(!readAgentsSeen());
  }, []);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (onSettingsPage) setSettingsForPage(true);
  }, [onSettingsPage]);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (onMorePage) setMoreForPage(true);
  }, [onMorePage]);
  const fold = (section: Section, to?: boolean) =>
    setFolded((was) => {
      const next = { ...was, [section]: to ?? !was[section] };
      saveFolded(next);
      return next;
    });
  const toggleSettings = () => {
    setSettingsForPage(false);
    fold('settings', settingsOpen);
  };
  const toggleMore = () => {
    setMoreForPage(false);
    fold('more', moreOpen);
  };

  // Read the clock again with every list read, so a menu left open past
  // midnight moves Today's chats to Yesterday.
  const { now, atWork, groups } = useMemo(() => {
    const at = nowProp ?? new Date();
    return { now: at, ...chatMenuLists(chats, at) };
  }, [chats, nowProp]);
  // The Inbox's badge counts the person's own chats that need them, as its
  // Needs you tab does (UX audit CH-04): none, no badge.
  const needsYou = atWork.filter((chat) => chat.mine && chat.state === 'needsYou').length;
  const inboxLabel = t('inboxLabel', { needsYou });
  const shownRuns = allRuns ? atWork : atWork.slice(0, AT_WORK_ROWS);
  // Titles more than one chat has ("What's new in Ansvisor and…"): their date leads them (CH-08).
  const repeated = useMemo(() => {
    const seen = new Map<string, number>();
    for (const chat of chats) {
      if (chat.title) seen.set(chat.title, (seen.get(chat.title) ?? 0) + 1);
    }
    return new Set([...seen].filter(([, count]) => count > 1).map(([title]) => title));
  }, [chats]);
  const row = (chat: ChatListItem) => (
    <ChatRow
      key={chat.id}
      dated={!!chat.title && repeated.has(chat.title)}
      chat={chat}
      active={pathname === `/dashboard/chat/${chat.id}`}
      onOpen={onNavigate}
      actions={rowActions?.(chat)}
      now={now}
    />
  );

  return (
    // One scroll area, the whole menu: New chat and Search chats stay at its top (UX audit CH-15).
    <nav
      aria-label={t('label')}
      className="chat-scroll flex h-full min-h-0 flex-col gap-1 overflow-y-auto px-3 pb-3 text-[13px]"
    >
      <div
        data-slot="chat-menu-top"
        className="sticky top-0 z-10 -mx-3 mb-1 bg-sidebar px-3 pt-3 pb-1"
      >
        <div className="mb-1 flex items-center gap-1.5">
          <button
            type="button"
            data-action="chatMenu.toggle"
            aria-label={open ? t('hide') : t('show')}
            title={t(open ? 'hideTip' : 'showTip', { keys: shortcutLabel('menu', isMac) })}
            aria-expanded={open}
            aria-controls="chat-menu"
            onClick={onToggle}
            className="flex size-7 shrink-0 items-center justify-center rounded-lg border bg-card text-muted-foreground outline-none transition-colors duration-150 hover:bg-sidebar-accent hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50 motion-reduce:transition-none"
          >
            <MenuToggleIcon />
          </button>
          <button
            type="button"
            data-action="chat.new"
            title={t('newChatTip', { keys: shortcutLabel('new', isMac) })}
            onClick={onNewChat}
            className="flex h-8 min-w-0 flex-1 items-center gap-2 rounded-[10px] border bg-card px-2.5 font-medium outline-none hover:bg-sidebar-accent focus-visible:ring-[3px] focus-visible:ring-ring/50"
          >
            <span aria-hidden>＋</span>
            {/* Plain, as the owner asked (30 Nov 2026): its keys show in the
                hover tip only, so the menu reads calm. */}
            {t('newChat')}
          </button>
        </div>
        {status === 'ready' && (
          <input
            id="chat-menu-search"
            type="search"
            data-action="chatMenu.searchChats"
            aria-label={t('searchLabel')}
            title={t('searchTip', { keys: shortcutLabel('search', isMac) })}
            placeholder={t('searchPlaceholder', { keys: shortcutLabel('search', isMac) })}
            autoComplete="off"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Escape' && query) {
                event.stopPropagation();
                setQuery('');
              }
            }}
            className="mt-1.5 mb-1 block w-full rounded-lg border bg-background px-2.5 py-1.5 text-[12.5px] outline-none placeholder:text-muted-foreground focus:border-foreground/30 [&::-webkit-search-cancel-button]:hidden"
          />
        )}
      </div>

      <SectionHead className="mt-0">
        {t('menu')}
        {folded.menu && needsYou > 0 && (
          <Link
            href="/dashboard/chat/inbox"
            data-action="chatMenu.openInbox"
            aria-label={inboxLabel}
            title={inboxLabel}
            onClick={onNavigate}
            className="ms-auto inline-flex items-center gap-1 rounded-md bg-foreground/10 px-1.5 text-[10.5px] leading-4 tracking-normal text-foreground/80 normal-case outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
          >
            <span aria-hidden className="size-1.5 rounded-full bg-amber-600 dark:bg-amber-400" />
            {needsYou}
          </Link>
        )}
        <FoldButton
          folded={folded.menu}
          label={t('toggleMenu')}
          controls="chat-menu-items"
          action="chatMenu.toggleMenuSection"
          onClick={() => fold('menu')}
        />
      </SectionHead>
      {!folded.menu && (
        <div id="chat-menu-items" className="flex flex-col gap-0.5">
          <MenuItem
            href="/dashboard/chat"
            action="chatMenu.openHome"
            active={pathname === '/dashboard/chat'}
            onNavigate={onNavigate}
          >
            {t('home')}
          </MenuItem>
          <MenuItem
            href="/dashboard/chat/inbox"
            action="chatMenu.openInbox"
            active={pathname === '/dashboard/chat/inbox'}
            onNavigate={onNavigate}
            label={needsYou > 0 ? inboxLabel : undefined}
          >
            {t('inbox')}
            {needsYou > 0 && (
              <span className="ms-auto inline-flex items-center gap-1.5">
                <span
                  aria-hidden
                  className="size-[7px] rounded-full bg-amber-600 dark:bg-amber-400"
                />
                <span className="min-w-[22px] rounded-md bg-foreground/10 px-1.5 text-center text-[11px] leading-[18px] text-foreground/80 tabular-nums">
                  {needsYou}
                </span>
              </span>
            )}
          </MenuItem>
          {/* Action Center › Agents, out of Chat: never the one open here (named so for screen readers). */}
          <MenuItem
            href="/dashboard/agents"
            action="chatMenu.openAgents"
            active={false}
            onNavigate={onNavigate}
            label={t('agentsLabel')}
            tip={t('agentsTip')}
          >
            {t('agentsShort')}
            {/* It leaves Chat for the Action Center (UX audit CH-05): the arrow says so. */}
            <ArrowUpRight
              aria-hidden
              data-slot="leaves-chat"
              className="size-3.5 shrink-0 text-muted-foreground"
            />
            {agentsNew && <NewPill />}
          </MenuItem>
          <MenuItem
            href="/dashboard/chat/skills"
            action="chatMenu.openSkills"
            active={pathname === '/dashboard/chat/skills'}
            onNavigate={onNavigate}
          >
            {t('skills')}
          </MenuItem>
          <SettingsMenu
            open={settingsOpen}
            onToggle={toggleSettings}
            pathname={pathname}
            onNavigate={onNavigate}
          />
          {/* Used less often: one click in, under More (the short menu, option A). */}
          <MoreMenu open={moreOpen} onToggle={toggleMore}>
            <ConnectionsMenu
              open={!folded.connections}
              onToggle={() => fold('connections')}
              active={onConnections}
              onNavigate={onNavigate}
            />
            <MenuItem
              href="/dashboard/chat/files"
              action="chatMenu.openFiles"
              active={onFiles}
              onNavigate={onNavigate}
            >
              {t('files')}
            </MenuItem>
            <MenuItem
              href="/dashboard/chat/scheduled"
              action="chatMenu.openScheduled"
              active={onScheduled}
              onNavigate={onNavigate}
              label={scheduled ? t('scheduledLabel', { count: scheduled }) : undefined}
            >
              {t('scheduled')}
              {scheduled > 0 && (
                <span className="ms-auto min-w-[22px] rounded-md bg-foreground/10 px-1.5 text-center text-[11px] leading-[18px] text-foreground/80 tabular-nums">
                  {scheduled}
                </span>
              )}
            </MenuItem>
          </MoreMenu>
        </div>
      )}

      {atWork.length > 0 && (
        <>
          <SectionHead>
            {t('atWork')}
            <Count value={atWork.length} />
            <DotLegend dots="menu" className="ms-0.5" />
            <FoldButton
              folded={folded.atWork}
              label={t('toggleAtWork')}
              controls="chat-menu-at-work"
              action="chatMenu.toggleAgentsAtWork"
              onClick={() => fold('atWork')}
            />
          </SectionHead>
          {!folded.atWork && (
            <div id="chat-menu-at-work">
              <div>{shownRuns.map(row)}</div>
              {atWork.length > AT_WORK_ROWS && (
                <button
                  type="button"
                  data-action={allRuns ? 'chatMenu.showLessRuns' : 'chatMenu.seeAllRuns'}
                  aria-expanded={allRuns}
                  aria-controls="chat-menu-at-work"
                  onClick={() => setAllRuns((was) => !was)}
                  className="block w-full rounded-lg py-[5px] pe-2 ps-[33px] text-start text-xs text-muted-foreground outline-none hover:bg-sidebar-accent hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50"
                >
                  {allRuns ? t('showLess') : t('seeAll', { count: atWork.length })}
                </button>
              )}
            </div>
          )}
        </>
      )}

      <div>
        <SectionHead>
          {t('chats')}
          {status === 'ready' && <Count value={total} />}
          <ChatBrandScopeToggle className="ms-auto" />
          <FoldButton
            folded={folded.chats}
            label={t('toggleChats')}
            controls="chat-menu-chats"
            action="chatMenu.toggleChats"
            onClick={() => fold('chats')}
          />
        </SectionHead>
        {!folded.chats && (
          <div id="chat-menu-chats">
            {status === 'loading' && (
              <div className="flex flex-col gap-2 px-2 py-1" aria-hidden>
                {[0, 1, 2, 3].map((i) => (
                  <Skeleton key={i} className="h-8 w-full" />
                ))}
              </div>
            )}
            {status === 'error' && (
              <p className="px-2 py-1 text-xs text-muted-foreground">
                {t('loadFailed')}{' '}
                <button
                  type="button"
                  onClick={onRetry}
                  className="underline underline-offset-2 hover:text-foreground"
                >
                  {t('retry')}
                </button>
              </p>
            )}
            {searching ? (
              <div role="region" aria-label={t('searchResults')} aria-live="polite">
                {found.chats.map(row)}
                {found.status === 'ready' && found.chats.length === 0 && (
                  <p className="px-2 py-1 text-xs text-muted-foreground">
                    {t('noMatch')}{' '}
                    <button
                      type="button"
                      data-action="emptyState.clearFilters"
                      onClick={() => setQuery('')}
                      className="underline underline-offset-2 hover:text-foreground"
                    >
                      {t('clearSearch')}
                    </button>
                  </p>
                )}
                {found.status === 'error' && (
                  <p className="px-2 py-1 text-xs text-muted-foreground">{t('searchFailed')}</p>
                )}
              </div>
            ) : (
              <>
                {status === 'ready' && groups.length === 0 && atWork.length === 0 && (
                  <p className="px-2 py-1 text-xs text-muted-foreground">{t('empty')}</p>
                )}
                {groups.map((group) => {
                  const label = groupLabel(group.group, t, now, locale);
                  // Pinned chats were kept on purpose: no Clear there.
                  const own = group.chats.filter((chat) => chat.mine);
                  const clearable = onClearGroup && group.group.kind !== 'pinned' && own.length > 0;
                  return (
                    <div key={group.key}>
                      <SectionHead>
                        {label}
                        {clearable && (
                          <button
                            type="button"
                            data-action="chatMenu.clearGroup"
                            aria-label={t('clearGroupLabel', { where: label, count: own.length })}
                            title={t('clearGroupLabel', { where: label, count: own.length })}
                            onClick={() => onClearGroup(own, label)}
                            className="ms-auto rounded-md px-1.5 text-[11px] tracking-normal normal-case outline-none hover:bg-sidebar-accent hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50"
                          >
                            {t('clearGroup')}
                          </button>
                        )}
                      </SectionHead>
                      {group.chats.map(row)}
                    </div>
                  );
                })}
              </>
            )}
            {status === 'ready' && (
              <div className="mt-1">
                <Link
                  href="/dashboard/chat/all"
                  data-action="chatMenu.openAllChats"
                  onClick={onNavigate}
                  className="block w-full rounded-lg p-2 text-[12.5px] text-muted-foreground outline-none hover:bg-sidebar-accent hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50"
                >
                  {t('allChats', { count: total })}
                </Link>
                <Link
                  href="/dashboard/chat/all?tab=archived"
                  data-action="chatMenu.openArchived"
                  onClick={onNavigate}
                  className="block w-full rounded-lg p-2 text-[12.5px] text-muted-foreground outline-none hover:bg-sidebar-accent hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50"
                >
                  {t('archivedLink', { count: archived })}
                </Link>
              </div>
            )}
          </div>
        )}
      </div>
    </nav>
  );
}

/** The chat menu with the person's chats from the shell's list. */
export function ChatMenu(
  props: Omit<
    ChatMenuViewProps,
    'status' | 'chats' | 'total' | 'archived' | 'pathname' | 'onRetry'
  >,
) {
  const { status, chats, total, archived, refresh } = useChatList();
  const actions = useChatActions();
  const pathname = usePathname();
  // Scheduled's count: read again as the person moves between Chat's pages.
  const [scheduled, setScheduled] = useState(0);
  useEffect(() => {
    let live = true;
    void countChatSchedules()
      .then((count) => live && setScheduled(count))
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [pathname]);
  return (
    <ChatMenuView
      scheduled={scheduled}
      rowActions={(chat) => <ChatRowMenu chat={chat} />}
      onClearGroup={actions ? (own, where) => actions.askDeleteMany(own, { where }) : undefined}
      {...props}
      status={status}
      chats={chats}
      total={total}
      archived={archived}
      pathname={pathname}
      onRetry={() => void refresh()}
    />
  );
}
