'use client';

import { useEffect, useMemo, type ReactNode } from 'react';
import { useTranslations } from 'next-intl';
import { CalendarClock, TriangleAlert } from 'lucide-react';
import { Link } from '@/i18n/navigation';
import { track } from '@/lib/analytics';
import { actionTexts, taskText } from '@/lib/action-center/display';
import { isReminderKind } from '@/lib/action-center/focus';
import { ACTION_CENTER_REVIEW } from '@/lib/action-center/tabs';
import {
  LIBRARY_IN_REVIEW,
  waitingRows,
  type WaitingAction,
  type WaitingRow,
} from '@/lib/action-center/waiting';
import { brokenReasons, type BrokenReason } from '@/lib/menu-dots';
import type { TodayWaiting } from '@/lib/actions/today-waiting';
import type { ChatListItem } from '@/lib/chat/conversations';
import { useChatAgentic } from '@/components/providers/chat-agentic-provider';
import { useHiddenMenuSections } from '@/components/providers/menu-access-provider';
import { useMenuStateStore } from '@/stores/use-menu-state-store';
import { buttonVariants } from '@/components/ui/button';
import { actionHref } from '@/lib/action-center/queue';
import { ActionGroup, ActionRow, ROW_LINK, RowBadge } from '../action-rows';
import { useTodayPart, useTodayRead, type TodayVisit } from './use-today';

/**
 * The person's own chats on this brand whose agent run waits for them, from
 * Chat's list: another brand's chats are that brand's Today.
 */
async function readAgentsWaiting(brandId: string): Promise<{ id: string; title: string | null }[]> {
  const res = await fetch(`/api/chat/conversations?brandId=${encodeURIComponent(brandId)}`, {
    cache: 'no-store',
  });
  const body = (res.ok ? await res.json() : null) as {
    ok?: boolean;
    chats?: ChatListItem[];
  } | null;
  if (!body?.ok || !Array.isArray(body.chats)) throw new Error('Chats could not be read');
  return body.chats
    .filter((chat) => chat.mine && chat.state === 'needsYou')
    .sort((a, b) => Date.parse(b.lastMessageAt) - Date.parse(a.lastMessageAt))
    .map((chat) => ({ id: chat.id, title: chat.title }));
}

/**
 * "Waiting for your OK", first on Today: the brand's agent runs and drafts
 * waiting for an OK, tasks due, weekly reminders, Needs review, prompts
 * waiting for a spot and new prompt ideas, each for a role that can act on
 * it and only while its section is on the person's menu
 * (lib/action-center/waiting.ts). Each is a compact row with one button.
 * With nothing waiting, or when its read fails, the group isn't there. Read
 * with Today's other parts, its agent runs beside them.
 */
export function WaitingSection({
  brandId,
  read,
  visit,
  onRows,
}: {
  brandId: string;
  /** The part's read, started with Today's others; null until the day is known. */
  read: Promise<TodayWaiting | null> | null;
  visit: TodayVisit;
  /** The rows listed, once read; null till then, and none when the read failed. */
  onRows: (rows: WaitingRow[] | null) => void;
}) {
  const tGroups = useTranslations('actionCenter.views.groups');
  const chatOn = useChatAgentic();
  const hidden = useHiddenMenuSections();
  const readAgents = chatOn && !hidden.has('agent');
  const load = useTodayPart(read);
  const agents = useTodayRead(readAgents && read ? brandId : null, () =>
    readAgentsWaiting(brandId),
  );
  // What broke: the menu's own read, shared, never read again here.
  const menuRead = useMenuStateStore((s) => s.read);
  const brokenKey = brokenReasons(menuRead?.brandId === brandId ? menuRead.state : null).join(',');

  const agentsDone = !readAgents || agents.status !== 'loading';
  const rows = useMemo(
    () =>
      load.status === 'ready' && agentsDone
        ? waitingRows({
            ...load.data,
            chatOn: readAgents,
            hidden,
            agents: agents.status === 'ready' ? agents.data : null,
            isReminder: isReminderKind,
            broken: brokenKey ? (brokenKey.split(',') as BrokenReason[]) : null,
          })
        : null,
    [load, agents, agentsDone, readAgents, hidden, brokenKey],
  );

  const { settle } = visit;
  const failed = load.status === 'failed';
  const count = rows ? rows.length : null;
  useEffect(() => {
    if (failed) settle('waiting', null);
    else if (count !== null) settle('waiting', count);
  }, [failed, count, settle]);
  // By value: the rows are built anew whenever the menu's sections are read again.
  const rowsKey = rows ? JSON.stringify(rows) : failed ? '[]' : null;
  useEffect(() => {
    onRows(rowsKey ? (JSON.parse(rowsKey) as WaitingRow[]) : null);
  }, [rowsKey, onRows]);

  if (!rows || rows.length === 0) return null;
  return (
    <ActionGroup part="waiting" title={tGroups('waiting')}>
      <ul className="space-y-1.5">
        {rows.map((row, index) => (
          <WaitingLine key={`${row.type}-${index}`} row={row} lead={index === 0} />
        ))}
      </ul>
    </ActionGroup>
  );
}

/** Tracked Prompts with the waiting prompts shown and the swap dialog open (PR 16). */
export const FREE_UP_HREF = '/dashboard/prompts/tracked?status=waiting&swap=1';

/**
 * Prompts waiting for a spot (admins and managers, PR 16): "3 prompts are
 * waiting for a spot · Free up a spot · See Growth", or once the plan has
 * room, "1 spot free · … · Track a waiting prompt": a waiting prompt never
 * starts by itself, so the person picks it in the swap dialog.
 */
function WaitingPromptsLine({
  row,
  lead,
}: {
  row: Extract<WaitingRow, { type: 'prompts' }>;
  lead: boolean;
}) {
  const t = useTranslations('prompts.waiting.today');
  const tVerbs = useTranslations('actionCenter.views.verbs');
  return (
    <ActionRow
      data-waiting={row.type}
      badge={<RowBadge>{row.count}</RowBadge>}
      title={
        !row.fits
          ? t('line', { count: row.count })
          : row.free === null
            ? t('roomUnlimited', { count: row.count })
            : t('room', { free: row.free, count: row.count })
      }
      buttons={
        <>
          {!row.fits && row.plan === 'starter' && (
            <Link
              href="/dashboard/settings?tab=billing"
              onClick={() => track('prompt_limit_see_growth', { source: 'today' })}
              className={ROW_LINK}
            >
              {t('seeGrowth')}
            </Link>
          )}
          <RowButton
            href={FREE_UP_HREF}
            type={row.type}
            title={row.fits ? t('track') : t('freeUp')}
            lead={lead}
          >
            {row.fits ? tVerbs('track') : tVerbs('swap')}
          </RowButton>
        </>
      }
    />
  );
}

/** A row's one-verb button; what it opens in full is its title. */
function RowButton({
  href,
  type,
  title,
  action,
  lead,
  children,
}: {
  href: string;
  type: WaitingRow['type'];
  title: string;
  action?: string;
  lead: boolean;
  children: ReactNode;
}) {
  return (
    <Link
      href={href}
      title={title}
      data-action={action}
      onClick={() => track('today_waiting_clicked', { type })}
      className={buttonVariants({ variant: lead ? 'default' : 'outline', size: 'sm' })}
    >
      {children}
    </Link>
  );
}

/** Where each "Fix this" row's link fixes it. */
export const FIX_HREF: Record<BrokenReason, string> = {
  searchConsole: '/dashboard/settings?tab=integrations',
  analytics: '/dashboard/settings?tab=integrations',
  aiBotsBlocked: '/dashboard/audit',
  publishFailed: '/dashboard/content/library',
  agentFailed: '/dashboard/agents',
};

/** What waits, and the button that opens it. */
function WaitingLine({ row, lead }: { row: WaitingRow; lead: boolean }) {
  if (row.type === 'prompts') return <WaitingPromptsLine row={row} lead={lead} />;
  return <WaitingActionLine row={row} lead={lead} />;
}

interface WaitingWords {
  badge: ReactNode;
  line: string;
  verb: string;
  /** The button in full, on hover. */
  link: string;
  href: string;
  action?: string;
}

function WaitingActionLine({
  row,
  lead,
}: {
  row: Exclude<WaitingRow, { type: 'prompts' }>;
  lead: boolean;
}) {
  const t = useTranslations('actionCenter.today.waiting');
  const tVerbs = useTranslations('actionCenter.views.verbs');
  const tTexts = useTranslations('actionCenter.actionTexts');
  const tTasks = useTranslations('actionCenter.actionTasks');
  const what = (item: WaitingAction) =>
    (item.firstStep ? taskText(item.firstStep, tTasks) : null) ||
    actionTexts(item.action, tTexts).title;

  const words = ((): WaitingWords => {
    switch (row.type) {
      case 'fix': {
        const reconnect = row.reason === 'searchConsole' || row.reason === 'analytics';
        const link = t(`fix.open.${row.reason}`);
        return {
          badge: <TriangleAlert className="size-3.5 text-red-600 dark:text-red-400" aria-hidden />,
          line: t(`fix.${row.reason}`),
          verb: reconnect ? link : tVerbs('open'),
          link,
          href: FIX_HREF[row.reason],
        };
      }
      case 'agent':
        return {
          badge: row.count,
          line:
            row.count === 1
              ? row.title
                ? t('agent.one', { title: row.title })
                : t('agent.oneUntitled')
              : t('agent.many', { count: row.count }),
          verb: tVerbs('review'),
          link: row.count === 1 ? t('agent.open') : t('agent.openNewest'),
          href: `/dashboard/chat/${encodeURIComponent(row.chatId)}`,
        };
      case 'drafts':
        return {
          badge: row.count,
          line: t('drafts.line', { count: row.count }),
          verb: tVerbs('review'),
          link: t('drafts.open', { count: row.count }),
          // Every draft in review, whoever wrote it (AC-03): the Library's In review tab.
          href:
            row.count === 1
              ? `/dashboard/content/editor/${encodeURIComponent(row.draftId)}`
              : LIBRARY_IN_REVIEW,
        };
      case 'due':
        return {
          badge: <CalendarClock className="size-3.5" aria-hidden />,
          line: t(row.overdue ? 'due.overdue' : 'due.today', { task: what(row.item) }),
          verb: tVerbs('open'),
          link: t('due.open'),
          href: actionHref(row.item.id),
        };
      case 'reminder':
        return {
          badge: <CalendarClock className="size-3.5" aria-hidden />,
          line: t('reminder.line', { title: actionTexts(row.item.action, tTexts).title }),
          verb: tVerbs('open'),
          link: t('reminder.open'),
          href: actionHref(row.item.id),
        };
      case 'review':
        return {
          badge: row.count,
          line: t('review.line', { count: row.count }),
          verb: tVerbs('review'),
          link: t('review.open'),
          href: ACTION_CENTER_REVIEW,
          action: 'today.needsReview',
        };
      case 'ideas':
        return {
          badge: row.count,
          line: t('ideas.line', {
            count: row.count,
            source: row.sources.length === 1 ? row.sources[0] : 'both',
          }),
          verb: tVerbs('see'),
          link: t('ideas.open'),
          href: '/dashboard/prompts/suggestions',
        };
    }
  })();

  return (
    <ActionRow
      data-waiting={row.type}
      badge={<RowBadge>{words.badge}</RowBadge>}
      title={words.line}
      buttons={
        <RowButton
          href={words.href}
          type={row.type}
          title={words.link}
          action={words.action}
          lead={lead}
        >
          {words.verb}
        </RowButton>
      }
    />
  );
}
