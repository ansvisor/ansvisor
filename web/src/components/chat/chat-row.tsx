'use client';

import type { ReactNode } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { Link } from '@/i18n/navigation';
import { ListProgress } from '@/components/agentic/list-dot';
import type { ChatListItem } from '@/lib/chat/conversations';
import { formatMonthDay, intlLocaleOf } from '@/lib/format';
import { cn } from '@/lib/utils';
import { MENU_ACTIVE_ROW } from '@/components/layout/nav-item-classes';
import { useChatActions } from './chat-actions';
import { ChatDot, chatDotOf } from './chat-dot';
import { RenameField } from './chat-menus';

/**
 * A time as the row says it: the clock today ("08:02"), else the day ("Oct 28"),
 * in `locale` (an Intl locale).
 */
export function rowTime(iso: string, now = new Date(), locale = 'en-US'): string {
  const at = new Date(iso);
  const sameDay = at.toDateString() === now.toDateString();
  return sameDay
    ? at.toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit', hour12: false })
    : at.toLocaleDateString(locale, { month: 'short', day: 'numeric' });
}

/**
 * A chat's one line under its title (CHAT-01 agentic update, "Chat rows"):
 * the step it is on while it works or waits, the result's time once done,
 * else its brand; amber while it needs the person, red once it stopped.
 * `t` is the `chatShell.menu` translations; `now` decides whether the time is
 * today's (a time) or an earlier day's (a date), written in `locale`.
 */
export function chatLineOf(
  chat: ChatListItem,
  t: ReturnType<typeof useTranslations>,
  now: Date = new Date(),
  locale = 'en-US',
): { line: string | null; tone: 'amber' | 'red' | null } {
  const step = chat.progress ? Math.min(chat.progress.done + 1, chat.progress.total) : 0;
  const total = chat.progress?.total ?? 0;
  switch (chat.state) {
    case 'needsYou':
      return {
        line: total ? t('line.needsYouStep', { step, total }) : t('line.needsYou'),
        tone: 'amber',
      };
    case 'running':
      return {
        line: total
          ? chat.step
            ? t('line.runningStep', { step, total, label: chat.step })
            : t('line.runningCount', { step, total })
          : t('line.running'),
        tone: null,
      };
    case 'paused':
      return {
        line: total ? t('line.pausedStep', { step, total }) : t('line.paused'),
        tone: null,
      };
    case 'done':
      return {
        line: chat.finishedAt
          ? t('line.doneAt', { time: rowTime(chat.finishedAt, now, locale) })
          : t('line.done'),
        tone: null,
      };
    case 'failed':
      return {
        line: chat.finishedAt
          ? t('line.failedAt', { time: rowTime(chat.finishedAt, now, locale) })
          : t('line.failed'),
        tone: 'red',
      };
    default:
      return { line: chat.brand, tone: null };
  }
}

/**
 * A chat in the chat menu (CHAT-01 agentic update, "Chat rows"): its dot
 * (the menu's: chat-dot.tsx),
 * its title — "New chat" shimmering until Chat names it, bold while a result
 * is unread — and one line: the step it is on while it works or waits, the
 * result's time once done, else its brand. A teammate's shared chat shows
 * their initials. A pinned chat shows the pin; double-clicking the title
 * renames it in place. The whole row opens the chat; `actions` (the row's ⋯)
 * sit over its right edge on hover and focus.
 */
/** A repeated title's lead: its time today, else its day ("08:02", "Nov 19"). */
function whenOf(iso: string, now = new Date(), locale = 'en-US'): string {
  const at = new Date(iso);
  return at.toDateString() === now.toDateString()
    ? at.toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
    : formatMonthDay(iso, undefined, locale);
}

export function ChatRow({
  chat,
  active,
  onOpen,
  actions,
  className,
  now,
  dated = false,
}: {
  chat: ChatListItem;
  active: boolean;
  onOpen?: () => void;
  actions?: ReactNode;
  className?: string;
  /** The menu's clock, so a row's time and the day groups agree. */
  now?: Date;
  /** Another chat in the list has its title: its date leads it (UX audit CH-08). */
  dated?: boolean;
}) {
  const t = useTranslations('chatShell.menu');
  const locale = intlLocaleOf(useLocale());
  const { line, tone: lineTone } = chatLineOf(chat, t, now, locale);
  const title = chat.title ?? t('untitled');
  const chatActions = useChatActions();
  // A pinned chat shows the pin where the dot is, unless it has a dot (CHAT-01 row menu).
  const dot =
    chat.pinned && !chatDotOf(chat) ? (
      <span
        aria-hidden
        className="mt-px flex size-4 shrink-0 items-center justify-center text-[10px] text-muted-foreground"
      >
        ⌖
      </span>
    ) : (
      <ChatDot chat={chat} className="mt-px" />
    );

  if (chatActions?.renaming?.id === chat.id && chatActions.renaming.where === 'row') {
    return (
      <div
        className={cn(
          'flex items-start gap-[9px] rounded-[9px] bg-sidebar-accent px-2 py-[7px]',
          className,
        )}
      >
        {dot}
        <RenameField chat={chat} />
      </div>
    );
  }

  return (
    <div
      className={cn(
        'group/row relative rounded-[9px] hover:bg-sidebar-accent',
        active && MENU_ACTIVE_ROW,
        className,
      )}
    >
      <Link
        href={`/dashboard/chat/${chat.id}`}
        data-action="chatMenu.openChat"
        aria-current={active ? 'page' : undefined}
        onClick={onOpen}
        className="flex items-start gap-[9px] rounded-[9px] px-2 py-[7px] outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
      >
        {dot}
        <span
          className={cn(
            'min-w-0 flex-1 text-[13px]',
            actions && 'group-hover/row:pe-7 group-focus-within/row:pe-7',
          )}
        >
          <span
            title={title}
            onDoubleClick={
              chatActions?.canEdit(chat)
                ? (event) => {
                    event.preventDefault();
                    chatActions.startRename(chat, 'row');
                  }
                : undefined
            }
            className={cn(
              'block truncate',
              chat.unread ? 'font-semibold text-foreground' : 'text-foreground/90',
              !chat.title && 'animate-pulse text-muted-foreground motion-reduce:animate-none',
            )}
          >
            {dated && (
              <span data-slot="chat-row-date" className="font-normal text-muted-foreground">
                {t('datedTitle', { when: whenOf(chat.lastMessageAt, now, locale) })}
              </span>
            )}
            {title}
          </span>
          {(line || chat.ownerInitials) && (
            <span
              className={cn(
                'flex min-w-0 items-center gap-1.5 text-[11.5px] text-muted-foreground',
                lineTone === 'amber' && 'text-amber-700 dark:text-amber-400',
                lineTone === 'red' && 'text-red-700 dark:text-red-400',
              )}
            >
              {chat.ownerInitials && (
                <span
                  title={t('sharedBy', { initials: chat.ownerInitials })}
                  className="shrink-0 rounded-[5px] bg-foreground/10 px-1 text-[10px] leading-4 font-medium text-foreground/80"
                >
                  {chat.ownerInitials}
                </span>
              )}
              {line && <span className="truncate">{line}</span>}
            </span>
          )}
          {chat.state === 'running' && chat.progress && (
            <ListProgress
              className="mt-[5px]"
              value={(chat.progress.done / Math.max(chat.progress.total, 1)) * 100}
            />
          )}
        </span>
      </Link>
      {actions}
    </div>
  );
}
