'use client';

import { useEffect, useId, useMemo, useState, type ReactNode } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { ArrowDownRight, ArrowUpRight } from 'lucide-react';
import { toast } from 'sonner';
import { useServerErrorText } from '@/hooks/use-server-error';
import { Link, useRouter } from '@/i18n/navigation';
import { AIProviderAvatar, resolveAIProvider } from '@/components/ai-provider-avatar';
import { useUpgradeGate } from '@/components/providers/upgrade-gate';
import { useUserRole } from '@/hooks/use-user-role';
import { readAgentsForYou } from '@/lib/actions/agents-for-you';
import { readFocusFill, readHomeShortcuts, readSinceYouLeft } from '@/lib/actions/chat-home';
import { dismissAgentsForYou } from '@/lib/actions/chat-prefs';
import { prepareChatTour } from '@/lib/actions/chat-tour';
import { track } from '@/lib/analytics';
import type { AgentForYou } from '@/lib/chat/agents-for-you';
import type { FocusArea } from '@/lib/chat/focus';
import type { ChatStartAudience } from '@/lib/chat/start-audience';
import { TOUR_PAGES } from '@/lib/chat/tour';
import { findAskAgainChat, startChatRun } from '@/lib/chat/start-chat';
import {
  focusGreeting,
  focusNews,
  focusStarters,
  NO_FILL,
  starterWords,
  type FocusFill,
  type RivalMove,
} from '@/lib/chat/focus-home';
import { dayPartOf, endOfWeek } from '@/lib/chat/home';
import { formatNumber, intlLocaleOf } from '@/lib/format';
import type { ShortcutId } from '@/lib/chat/shortcuts';
import type { SinceMove, SinceYouLeft } from '@/lib/chat/since';
import { platformName } from '@/lib/signals/names';
import { cn } from '@/lib/utils';
import { useBrandStore } from '@/stores/use-brand-store';
import { NewPill } from '@/components/agentic/new-pill';
import { useFillHomeDraft, useHomeChat } from './home-draft';
import { useChatList } from './chat-list-provider';
import { inboxItems, ofBrand, useNow } from './chat-inbox';
import { FocusPill, useChatFocus } from './focus-picker';
import { AgentsForYou } from './agents-for-you';
import { ForYouNow } from './for-you-now';
import { useChatTour } from './tour/chat-tour';
import { useChatWelcome, WelcomeCard } from './welcome-card';

/** The underlined link in the greeting's line (mockup `.hlnk`). */
const LINK =
  'text-foreground underline decoration-foreground/20 underline-offset-2 hover:decoration-foreground';

/** What the Default view's line reads (00485): a rival's move, as Competitors' does. */
const DEFAULT_LINE: FocusArea[] = ['comp'];

export interface ChatHomeViewProps {
  firstName: string | null;
  /** The person's local time; null until it is known (no greeting yet, no shift). */
  now: Date | null;
  /** Inbox items, and how many need the person. */
  inbox: number;
  needsYou: number;
  /** Action Center tasks due this week; null until read, or when it can't be. */
  dueTasks: number | null;
  /** Pages whose citations the brand lost, and drafts ready to publish; null until read. */
  lostPages: number | null;
  readyDrafts: number | null;
  /** When the person's Weekly report job runs next (ISO), this coming week; null for none or until read. */
  nextReport?: string | null;
  /** The person may change things: the jobs that write show, and More. */
  canChange: boolean;
  /**
   * Asks Chat in a new chat: the "For you now" chips (a shortcut's with its
   * id, W2-09), and Since you left's Why? and Which ones?.
   */
  onAsk: (message: string, shortcutId?: ShortcutId) => void;
  starting: boolean;
  /** "Since you left": null until read, or with nothing to show. */
  since?: SinceYouLeft | null;
  /** The person's focus and the pill that opens the picker (CHAT-24 §3); none without it. */
  focus?: { areas: FocusArea[]; onEdit: () => void } | null;
  /**
   * The workspace's words the focus fills its questions and line with
   * (CHAT-24 §4); null until read, so no question shows in the wrong words.
   */
  words?: { fill: FocusFill; rivalMove: RivalMove | null } | null;
  /**
   * What's new (CHAT-11 §B): the newest unread update of the last 14 days
   * for the New line, and whether any is unread for the chip's dot; null
   * until read.
   */
  whatsNew?: WhatsNewHome | null;
  /** Show me: puts the update's question in the box, unsent. */
  onShowMe?: (feature: string) => void;
  /**
   * Agents for you (AGENTS plan §8, #11): the ready-to-use agents for a
   * person new to the workspace, and whether they may turn one on; null
   * while it isn't shown. The Default view shows it too (owner, 2026-11-06).
   */
  agentsForYou?: { agents: AgentForYou[]; canTurnOn: boolean } | null;
  /** Hide on Agents for you: it stays hidden. */
  onHideAgents?: () => void;
  /**
   * The welcome card for the free trial and the demo (00486), right above
   * the box, with "Welcome, {name}" in place of the time of day and its own
   * line while the first results are on their way; null without one.
   */
  welcome?: { card: ReactNode; line: string | null } | null;
}

/** What's new as Chat Home shows it. */
export interface WhatsNewHome {
  line: { feature: string; homeLine: string } | null;
  unread: boolean;
}

/**
 * The New line under the shortcuts (CHAT-11 items 7–9, mockup `#s-home`):
 * the New tag, the update's one sentence and Show me, which fills the box
 * with "What's new: how can {feature} help me?" and doesn't send.
 */
function WhatsNewLine({
  line,
  onShowMe,
}: {
  line: { feature: string; homeLine: string };
  onShowMe: (feature: string) => void;
}) {
  const t = useTranslations('chatShell.home.whatsNew');
  return (
    <div
      data-slot="whats-new-line"
      className="mb-4 flex flex-wrap items-center gap-2 rounded-xl border bg-card px-3 py-2 text-[13px]"
    >
      <NewPill />
      <span className="min-w-0 flex-1">{line.homeLine}</span>
      <button
        type="button"
        data-action="whatsNew.showMe"
        onClick={() => onShowMe(line.feature)}
        className="rounded-[20px] border border-foreground px-[9px] py-px text-[11.5px] font-medium text-foreground outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
      >
        {t('showMe')}
      </button>
    </div>
  );
}

/**
 * "New for you" (CHAT-24 §4f, mockup `.nfy`): up to four new skills for the
 * picked areas, in turn, hidden when none matches. One starts a new chat
 * with the skill, which asks what it needs before it changes anything.
 */
function NewForYou({
  areas,
  starting,
  onAsk,
}: {
  areas: readonly FocusArea[];
  starting: boolean;
  onAsk: (message: string) => void;
}) {
  const t = useTranslations('chatShell.home.byFocus.newForYou');
  const titleId = useId();
  const picks = focusNews(areas);
  if (picks.length === 0) return null;
  return (
    <div className="@container mb-4">
      <div
        id={titleId}
        className="mx-0.5 mb-1 text-[11px] tracking-[.4px] text-muted-foreground uppercase"
      >
        {t('title')}
      </div>
      <div role="group" aria-labelledby={titleId} className="grid gap-2 @lg:grid-cols-2">
        {picks.map((pick) => (
          <button
            key={pick.skill}
            type="button"
            data-action="dept.openNew"
            data-skill={pick.skill}
            disabled={starting}
            onClick={() => {
              track('chat_focus_new_clicked', { area: pick.area, skill: pick.skill });
              onAsk(`/${pick.skill}`);
            }}
            className="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-x-2 gap-y-0.5 rounded-xl border bg-card px-3 py-2.5 text-start outline-none hover:border-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:opacity-50"
          >
            <span className="rounded-md border px-1.5 py-px text-[10.5px] tracking-[.05em] text-muted-foreground uppercase">
              {t('skill')}
            </span>
            <b className="text-[13px] font-semibold">/{pick.skill}</b>
            <span className="col-span-full text-[12.5px] leading-[1.4] text-muted-foreground">
              {t(`skills.${pick.skill}`)}
            </span>
          </button>
        ))}
      </div>
    </div>
  );
}

/**
 * "Start with a question" (CHAT-24 §4, mockup `.stq`): four questions, every
 * picked area in turn, filled with the workspace's own competitor, topic
 * and market or in their general wording. One starts a new chat with it.
 */
function StartWithQuestion({
  areas,
  fill,
  starting,
  onAsk,
}: {
  areas: readonly FocusArea[];
  fill: FocusFill;
  starting: boolean;
  onAsk: (message: string) => void;
}) {
  const t = useTranslations('chatShell.home.byFocus');
  const titleId = useId();
  const picks = focusStarters(areas);
  if (picks.length === 0) return null;
  return (
    <div className="@container mb-4">
      <div
        id={titleId}
        className="mx-0.5 mb-1 text-[11px] tracking-[.4px] text-muted-foreground uppercase"
      >
        {t('startTitle')}
      </div>
      <div role="group" aria-labelledby={titleId} className="grid gap-2 @lg:grid-cols-2">
        {picks.map((pick, index) => {
          const words = starterWords(pick.starter, fill);
          const question = t(`starters.${words.key}`, words.values);
          return (
            <button
              key={pick.starter}
              type="button"
              data-action="dept.starter"
              data-starter={pick.starter}
              disabled={starting}
              onClick={() => {
                track('chat_starter_clicked', { area: pick.area, index });
                onAsk(question);
              }}
              className="flex items-start gap-2 rounded-xl border bg-card px-3 py-2.5 text-start text-[13px] leading-[1.4] outline-none hover:border-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:opacity-50"
            >
              <span aria-hidden="true" className="text-muted-foreground">
                ›
              </span>
              {question}
            </button>
          );
        })}
      </div>
    </div>
  );
}

const shortDay = (date: Date, locale: string, utc = false) =>
  date.toLocaleDateString(locale, {
    month: 'short',
    day: 'numeric',
    ...(utc ? { timeZone: 'UTC' } : {}),
  });

/**
 * One block of "Since you left" (CHAT-22 §1, mockup `.since`): the engine's
 * citations and how far they moved since the first day counted, with the
 * question that asks Chat why (a drop) or which ones (a win).
 */
function SinceBlock({
  label,
  kind,
  move,
  since,
  starting,
  onAsk,
}: {
  label: string;
  kind: 'drop' | 'win';
  move: SinceMove;
  since: SinceYouLeft;
  starting: boolean;
  onAsk: (message: string) => void;
}) {
  const t = useTranslations('chatShell.home.since');
  const locale = intlLocaleOf(useLocale());
  const engine = platformName(move.engine);
  const day = shortDay(new Date(`${since.from}T00:00:00Z`), locale, true);
  const count = Math.abs(move.now - move.before);
  const Arrow = kind === 'drop' ? ArrowDownRight : ArrowUpRight;
  const lastVisit = new Date(since.seenAt).toLocaleDateString(locale, {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
  });
  return (
    <div className="min-w-0 rounded-[14px] border bg-card px-3.5 py-3 shadow-sm">
      <small className="mb-1 flex items-baseline gap-1.5 text-[11px] tracking-[.4px] text-muted-foreground uppercase">
        {label}
        <span
          className="ms-auto tracking-normal normal-case"
          title={t('lastVisit', { date: lastVisit })}
        >
          {t('when', { day })}
        </span>
      </small>
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <span className="inline-flex min-w-0 items-center gap-1">
          <AIProviderAvatar
            provider={resolveAIProvider(move.engine)}
            plain
            className="h-3.5 w-3.5"
          />
          {t('citations', { engine })}
        </span>
        <span
          className={cn(
            'inline-flex items-center gap-[3px] rounded-full py-1 pe-[9px] ps-1.5 text-[13px] leading-none font-semibold tabular-nums',
            kind === 'drop'
              ? 'bg-red-50 text-red-700 dark:bg-red-950/40 dark:text-red-400'
              : 'bg-green-50 text-green-700 dark:bg-green-950/40 dark:text-green-400',
          )}
        >
          <Arrow aria-hidden="true" className="h-[13px] w-[13px] shrink-0" strokeWidth={2.25} />
          <span aria-hidden="true">{formatNumber(count)}</span>
          <span className="sr-only">{t(kind === 'drop' ? 'down' : 'up', { count })}</span>
        </span>
        <button
          type="button"
          data-action={kind === 'drop' ? 'why.open' : 'win.open'}
          disabled={starting}
          onClick={() => onAsk(t(kind === 'drop' ? 'whyMessage' : 'winMessage', { engine, day }))}
          className="rounded-[20px] border border-foreground px-[9px] py-px text-[11.5px] font-medium text-foreground disabled:opacity-50"
        >
          {t(kind === 'drop' ? 'why' : 'whichOnes')}
        </button>
      </div>
    </div>
  );
}

/**
 * Chat Home's top (CHAT-01 items 10, 12; mockup #s-home): "Good afternoon,
 * Alex" by the person's own clock; one line under it — what needs them, as
 * a link to the Inbox, or "All caught up."; "Since you left" (CHAT-22 §1)
 * when citations moved since the person last left Home; then "For you now"
 * (CHAT-08 v2), this week's Action Center tasks one of its chips; for a
 * person new to the workspace, "Agents for you" (AGENTS plan §8, #11)
 * before New for you, off the Default view as the other blocks. The
 * composer follows.
 */
export function ChatHomeView({
  firstName,
  now,
  inbox,
  needsYou,
  dueTasks,
  lostPages,
  readyDrafts,
  nextReport = null,
  canChange,
  onAsk,
  starting,
  since = null,
  focus = null,
  words = null,
  whatsNew = null,
  onShowMe,
  agentsForYou = null,
  onHideAgents,
  welcome = null,
}: ChatHomeViewProps) {
  const t = useTranslations('chatShell.home');
  const areas = focus?.areas ?? [];
  // The Default view (00485): the greeting, one line, the pill and the box, in the middle.
  const plain = focus !== null && areas.length === 0;
  // The focus's line (CHAT-24 §4) when nothing needs the person: what needs them comes
  // first. The Default view says how a rival moved, as Competitors does.
  const focusLine =
    needsYou === 0 && words ? focusGreeting(plain ? DEFAULT_LINE : areas, words) : null;
  const part = now ? dayPartOf(now.getHours()) : null;
  // The first block says "Since you left"; a win beside a drop is "One win".
  const blocks = since
    ? (
        [
          ['drop', since.drop],
          ['win', since.win],
        ] as const
      ).filter((block): block is ['drop' | 'win', SinceMove] => block[1] !== null)
    : [];
  // Agents for you: with Home's blocks on a focused Home, and on its own under the
  // greeting on the Default view, where only a new member gets it (owner, 2026-11-06).
  const agents =
    agentsForYou && agentsForYou.agents.length > 0 && onHideAgents ? (
      <AgentsForYou
        agents={agentsForYou.agents}
        canTurnOn={agentsForYou.canTurnOn}
        onHide={onHideAgents}
      />
    ) : null;
  return (
    <div className="mx-auto w-full max-w-[720px] px-5">
      <div
        className={cn(
          'mb-[18px] text-center',
          plain ? (welcome || agents ? 'mt-[12vh]' : 'mt-[20vh]') : 'mt-[34px]',
        )}
      >
        <h1
          className={cn(
            'font-bold',
            plain ? 'min-h-10 text-[34px] tracking-[-.9px]' : 'min-h-8 text-2xl tracking-[-.6px]',
          )}
        >
          {welcome
            ? firstName
              ? t('welcome.greeting', { name: firstName })
              : t('welcome.greetingNoName')
            : part &&
              (firstName
                ? t(`greeting.${part}`, { name: firstName })
                : t(`greetingNoName.${part}`))}
        </h1>
        <p className="mt-1.5 min-h-5 text-muted-foreground">
          {welcome?.line ? (
            welcome.line
          ) : needsYou > 0 ? (
            <>
              {t('workedWhileAway')}{' '}
              <Link href="/dashboard/chat/inbox" data-action="home.openInbox" className={LINK}>
                {t('needsYou', { count: needsYou })}
              </Link>
              .
            </>
          ) : focusLine ? (
            // The rival links to its numbers on Competitors (UX audit CH-06).
            t.rich(`byFocus.${focusLine.key}`, {
              ...focusLine.values,
              link: (chunks) => (
                <Link href="/dashboard/competitors" data-action="home.openRival" className={LINK}>
                  {chunks}
                </Link>
              ),
            })
          ) : inbox > 0 ? (
            t('workedWhileAway')
          ) : (
            t('caughtUp')
          )}
        </p>
        {focus && <FocusPill areas={focus.areas} onEdit={focus.onEdit} />}
      </div>
      {!plain && since && blocks.length > 0 && (
        <div
          className={cn(
            'mb-3 grid gap-2',
            blocks.length > 1 && 'grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]',
          )}
        >
          {blocks.map(([kind, move], i) => (
            <SinceBlock
              key={kind}
              label={t(i === 0 ? 'since.left' : 'since.oneWin')}
              kind={kind}
              move={move}
              since={since}
              starting={starting}
              onAsk={onAsk}
            />
          ))}
        </div>
      )}
      {!plain && (
        <>
          <ForYouNow
            dueTasks={dueTasks}
            lostPages={lostPages}
            readyDrafts={readyDrafts}
            nextReport={nextReport}
            canChange={canChange}
            starting={starting}
            onAsk={onAsk}
            focus={areas}
            whatsNew={whatsNew ? { unread: whatsNew.unread } : null}
          />
          {whatsNew?.line && onShowMe && <WhatsNewLine line={whatsNew.line} onShowMe={onShowMe} />}
          {areas.length > 0 && words && (
            <StartWithQuestion areas={areas} fill={words.fill} starting={starting} onAsk={onAsk} />
          )}
          {agents}
          <NewForYou areas={areas} starting={starting} onAsk={onAsk} />
        </>
      )}
      {plain && agents}
      {welcome?.card}
    </div>
  );
}

/**
 * A leave of Home is kept a moment later, so React's dev remount, or coming
 * straight back, doesn't count as one.
 */
let leaveTimer: ReturnType<typeof setTimeout> | null = null;

/**
 * Keeps when the person leaves Chat Home (chat_user_prefs.home_seen_at):
 * "Since you left" counts from it on their next visit, on any device. Sent
 * with keepalive, so a closing or reloading page still keeps it. A failure
 * only means the next visit counts from an earlier day.
 */
function useHomeSeen() {
  useEffect(() => {
    if (leaveTimer) clearTimeout(leaveTimer);
    leaveTimer = null;
    const leave = () =>
      void fetch('/api/chat/home-seen', { method: 'POST', keepalive: true }).catch(() => undefined);
    window.addEventListener('pagehide', leave);
    return () => {
      window.removeEventListener('pagehide', leave);
      leaveTimer = setTimeout(() => {
        leaveTimer = null;
        leave();
      }, 1000);
    };
  }, []);
}

/**
 * Chat Home's top with the person's chats, the active brand's counts for
 * "For you now" and "Since you left": a chip, Why? and Which ones? ask Chat
 * in a new chat, then open it while it works; while the workspace is
 * read-only or the demo brand is open, they open the upgrade dialog instead.
 * The free trial and the demo get the welcome card (00486): its topics start
 * the product tour beside their pages, and it goes once the tour ends.
 */
export function ChatHome({
  firstName,
  welcome: audience = null,
  newMember = false,
}: {
  firstName: string | null;
  /** Who the welcome card greets (00486); null for no card. */
  welcome?: ChatStartAudience | null;
  /**
   * Agents for you is open for the person (readAgentsForYouOpen): the
   * Default view shows it, and reads it, for them only (owner, 2026-11-06).
   */
  newMember?: boolean;
}) {
  const t = useTranslations('chatShell.home');
  const serverError = useServerErrorText();
  const router = useRouter();
  const welcome = useChatWelcome(audience);
  const tour = useChatTour();
  // The tour runs in the side panel; without it a topic only opens its page.
  const tourOn = !!tour?.available;
  const welcomeShown = welcome.shown && !tour?.finished;
  // The tour's words in the person's language, made while the card shows.
  useEffect(() => {
    if (welcomeShown && tourOn) void prepareChatTour().catch(() => undefined);
  }, [welcomeShown, tourOn]);
  const now = useNow();
  const brandId = useBrandStore((s) => s.activeBrandId);
  const { chats } = useChatList();
  const { isLocked, openUpgrade } = useUpgradeGate();
  const { canManage } = useUserRole();
  const focusCtx = useChatFocus();
  const [counts, setCounts] = useState<{
    brandId: string;
    dueTasks: number;
    lostPages: number;
    readyDrafts: number;
    nextReport: string | null;
  } | null>(null);
  const [since, setSince] = useState<{ brandId: string; since: SinceYouLeft } | null>(null);
  const [words, setWords] = useState<{
    key: string;
    fill: FocusFill;
    rivalMove: RivalMove | null;
  } | null>(null);
  const [starting, setStarting] = useState(false);
  const [forYou, setForYou] = useState<{
    brandId: string;
    agents: AgentForYou[];
    canTurnOn: boolean;
  } | null>(null);
  const [agentsHidden, setAgentsHidden] = useState(false);
  // The Default view (00485) reads only its line, from the Competitors area.
  const plain = focusCtx !== null && focusCtx.focus.length === 0;
  const focusKey = plain ? DEFAULT_LINE.join(',') : (focusCtx?.focus.join(',') ?? '');
  const wordsKey = `${brandId}|${focusKey}`;
  const items = useMemo(() => inboxItems(ofBrand(chats, brandId)), [chats, brandId]);
  const needsYou = items.filter((c) => c.state === 'needsYou').length;
  const weekEnd = now ? endOfWeek(now) : null;

  useEffect(() => {
    if (plain || !brandId || !weekEnd) return;
    let current = true;
    void readHomeShortcuts(brandId, weekEnd)
      .then((result) => {
        if (!current) return;
        setCounts(
          result.ok
            ? {
                brandId,
                dueTasks: result.dueTasks,
                lostPages: result.lostPages,
                readyDrafts: result.readyDrafts,
                nextReport: result.nextReport,
              }
            : null,
        );
      })
      .catch(() => {
        if (current) setCounts(null);
      });
    return () => {
      current = false;
    };
  }, [plain, brandId, weekEnd]);

  useEffect(() => {
    if (plain || !brandId) return;
    let current = true;
    void readSinceYouLeft(brandId)
      .then((result) => {
        if (current) setSince(result.ok && result.since ? { brandId, since: result.since } : null);
      })
      .catch(() => {
        if (current) setSince(null);
      });
    return () => {
      current = false;
    };
  }, [plain, brandId]);

  useEffect(() => {
    if (!brandId || !focusKey) return;
    let current = true;
    const key = `${brandId}|${focusKey}`;
    const unknown = { key, fill: NO_FILL, rivalMove: null };
    void readFocusFill(brandId, focusKey.split(','))
      .then((result) => {
        if (current) {
          setWords(result.ok ? { key, fill: result.fill, rivalMove: result.rivalMove } : unknown);
        }
      })
      .catch(() => {
        if (current) setWords(unknown);
      });
    return () => {
      current = false;
    };
  }, [brandId, focusKey]);

  // Agents for you (AGENTS plan §8, #11): for the open brand, while it is open for the
  // person. The Default view (00485) reads it for a new member only (owner, 2026-11-06).
  // While the welcome card shows (the trial, the demo), the tour comes first: one card
  // at a time, and Agents for you follows once the card is gone (owner, 2026-11-06).
  const agentsShown = (!plain || newMember) && !welcomeShown;
  useEffect(() => {
    if (!agentsShown || !brandId) return;
    let current = true;
    void readAgentsForYou(brandId)
      .then((result) => {
        if (current) {
          setForYou(
            result.ok && result.agents.length > 0
              ? { brandId, agents: result.agents, canTurnOn: result.canTurnOn }
              : null,
          );
        }
      })
      .catch(() => {
        if (current) setForYou(null);
      });
    return () => {
      current = false;
    };
  }, [agentsShown, brandId]);

  useHomeSeen();

  // What's new for the person's plan: the New line and the chip's dot (CHAT-11 §B,
  // item 19). The Default view shows neither.
  const [whatsNew, setWhatsNew] = useState<WhatsNewHome | null>(null);
  const fillBox = useFillHomeDraft();
  const homeChat = useHomeChat();
  useEffect(() => {
    if (plain) return;
    let current = true;
    void fetch('/api/chat/whats-new?unread=true&limit=1&days=14')
      .then((res) => res.json())
      .then((body: { ok?: boolean; hasUnread?: boolean; entries?: WhatsNewHome['line'][] }) => {
        if (!current || !body?.ok) return;
        const first = body.entries?.[0] ?? null;
        setWhatsNew({
          line: first ? { feature: first.feature, homeLine: first.homeLine } : null,
          unread: !!body.hasUnread,
        });
        if (first) track('chat_whats_new_line_shown', { feature: first.feature });
      })
      .catch(() => undefined);
    return () => {
      current = false;
    };
  }, [plain]);

  async function startChat(message: string, shortcutId?: ShortcutId) {
    if (starting) return;
    // A read-only workspace, or the demo brand, starts no run: the upgrade
    // dialog opens instead, as it does for the composer's message.
    if (isLocked) {
      openUpgrade();
      return;
    }
    // What's new has one chat: asked again, it goes on in the person's
    // What's new chat rather than adding one each time.
    if (message === t('forYou.whatsNewMessage')) {
      setStarting(true);
      const chatId = await findAskAgainChat(message, brandId ?? null);
      if (chatId) {
        const started = await startChatRun(message, brandId ?? null, { conversationId: chatId });
        if (started.ok) {
          router.push(`/dashboard/chat/${started.chatId}`);
          return;
        }
      }
      setStarting(false);
    }
    // Home's chat below takes it at once: the page gives way and the question shows with the
    // run's first step while it starts (owner, 2026-11-09).
    if (homeChat?.send(message, shortcutId)) return;
    setStarting(true);
    const started = await startChatRun(message, brandId ?? null, { shortcutId });
    if (!started.ok) {
      setStarting(false);
      // A read-only workspace, or a chat on the demo brand: the plans.
      if (started.code === 'subscription_inactive' || started.code === 'demo_brand') openUpgrade();
      else toast.error(serverError(started, started.error ?? t('startFailed')));
      return;
    }
    // The run goes on without this page: the chat picks up its stream.
    router.push(`/dashboard/chat/${started.chatId}`);
  }

  // A chat started from Home is its own page now: the greeting and the rest give way.
  if (homeChat?.started) return null;
  // The counts of the brand open now: none while another brand's are shown.
  const mine = counts && counts.brandId === brandId ? counts : null;
  return (
    <ChatHomeView
      firstName={firstName}
      now={now}
      inbox={items.length}
      needsYou={needsYou}
      dueTasks={mine ? mine.dueTasks : null}
      lostPages={mine ? mine.lostPages : null}
      readyDrafts={mine ? mine.readyDrafts : null}
      nextReport={mine ? mine.nextReport : null}
      canChange={canManage}
      onAsk={(message, shortcutId) => void startChat(message, shortcutId)}
      starting={starting}
      since={since && since.brandId === brandId ? since.since : null}
      focus={focusCtx ? { areas: focusCtx.focus, onEdit: focusCtx.edit } : null}
      words={words && words.key === wordsKey ? words : null}
      whatsNew={whatsNew}
      onShowMe={(feature) => {
        track('chat_whats_new_show_me', { feature });
        fillBox?.(t('whatsNew.showMeMessage', { feature }));
        document.querySelector<HTMLTextAreaElement>('[data-action="composer.input"]')?.focus();
      }}
      agentsForYou={
        agentsShown && !agentsHidden && forYou && forYou.brandId === brandId ? forYou : null
      }
      onHideAgents={() => {
        // Hidden at once; kept for every device. One that didn't save shows again next visit.
        setAgentsHidden(true);
        void dismissAgentsForYou().catch(() => undefined);
      }}
      welcome={
        welcomeShown
          ? {
              line: welcome.run ? t('welcome.onTheirWay') : null,
              card: (
                <WelcomeCard
                  trial={welcome.trial}
                  run={welcome.run}
                  connect={welcome.connect}
                  starting={!!tour?.busy}
                  onTopic={(topic) => {
                    track('chat_welcome_topic', { topic });
                    if (tour && tourOn) void tour.show(topic, 'topic');
                    else router.push(TOUR_PAGES[topic]);
                  }}
                  onEverything={() => {
                    track('chat_welcome_topic', { topic: 'everything' });
                    if (tour && tourOn) void tour.show('visibility', 'everything');
                    else router.push(TOUR_PAGES.visibility);
                  }}
                  onDismiss={welcome.dismiss}
                />
              ),
            }
          : null
      }
    />
  );
}
