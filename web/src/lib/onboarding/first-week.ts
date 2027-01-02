/**
 * A new brand's first week (owner, 2026-12-29): twelve small steps, one at
 * a time, from the answers to setup's own prompts on (owner, 2026-12-30), in a bar over every page (components/onboarding-guide/first-week).
 * What is done is the brand's, read from its data (lib/actions/first-week),
 * so doing a step anywhere ticks it for the whole team; where a person is in
 * them is kept in their browser, for each brand. Trying Chat and arranging the
 * menu are each person's own (owner, 2027-01-02): ticked in their browser alone.
 */

export const FIRST_WEEK_STEPS = [
  'tracked',
  'suggestions',
  'keywords',
  'overview',
  'explore',
  'content',
  'audit',
  'connect',
  'chat',
  'menu',
  'plan',
  'team',
] as const;
export type FirstWeekStep = (typeof FIRST_WEEK_STEPS)[number];

/** How long after a brand is added its first week's bar shows. */
export const FIRST_WEEK_DAYS = 7;

export function inFirstWeek(createdAt: string | undefined, now: number): boolean {
  const at = createdAt ? Date.parse(createdAt) : NaN;
  return Number.isFinite(at) && now - at < FIRST_WEEK_DAYS * 24 * 60 * 60 * 1000;
}

/** Steps nothing in the brand's data shows: done once a person went through them. */
export const SEEN_STEPS: ReadonlySet<FirstWeekStep> = new Set([
  'tracked',
  'overview',
  'chat',
  'menu',
]);

/** Steps each person does for themselves: a teammate's doesn't tick them, and no brand asks twice. */
export const PERSONAL_STEPS: ReadonlySet<FirstWeekStep> = new Set(['chat', 'menu']);

/** Steps a person may say they won't do: they count as done. */
export const SKIPPABLE_STEPS: ReadonlySet<FirstWeekStep> = new Set(['keywords', 'connect']);

export const canMarkStep = (step: string): step is FirstWeekStep =>
  SEEN_STEPS.has(step as FirstWeekStep) || SKIPPABLE_STEPS.has(step as FirstWeekStep);

/** The getting_started_steps key a step's mark is kept under, within its `^[a-z_]{1,40}$`. */
export const firstWeekRecordKey = (step: FirstWeekStep) => `first_week_${step}`;

/** What the brand has, as the steps read it. */
export interface FirstWeekFacts {
  /** Prompts tracked now. */
  tracked: number;
  /** How many the first ones are: 50, or what the plan has room for. */
  goal: number;
  /** Prompts were written from the brand's own keyword list. */
  keywords: boolean;
  /** Tracked from ChatGPT's own searches or follow-up questions. */
  explored: boolean;
  optimized: boolean;
  created: boolean;
  faq: boolean;
  audited: boolean;
  gsc: boolean;
  ga: boolean;
  /** The AI Traffic code saw a visit. */
  visits: boolean;
  /** A store's catalog is read; true for a brand that doesn't sell online. */
  catalog: boolean;
  team: boolean;
  /** Marked by a person: the steps gone through or skipped. */
  marked: FirstWeekStep[];
}

/** What of it only this person's page knows: their role, the plan and what they just did. */
export interface FirstWeekView {
  /** Admins only: the plan and the team are theirs. */
  canAdmin: boolean;
  /** A plan to choose; false self-hosted. */
  isCloud: boolean;
  /** On a trial without a card, no plan chosen yet. */
  onTrial: boolean;
  /** Chat opens beside the pages: on for the workspace, and not turned off by them. */
  hasChat: boolean;
}

/** The steps a person gets. */
export function firstWeekSteps({
  canAdmin,
  isCloud,
  hasChat,
}: Pick<FirstWeekView, 'canAdmin' | 'isCloud' | 'hasChat'>): FirstWeekStep[] {
  return FIRST_WEEK_STEPS.filter(
    (step) =>
      (step !== 'plan' || (canAdmin && isCloud)) &&
      (step !== 'team' || canAdmin) &&
      (step !== 'chat' || hasChat),
  );
}

export function firstWeekDone(
  facts: FirstWeekFacts | null,
  marked: readonly string[],
  { onTrial }: Pick<FirstWeekView, 'onTrial'>,
): Set<FirstWeekStep> {
  const has = (step: FirstWeekStep) => marked.includes(step) || !!facts?.marked.includes(step);
  const done = new Set<FirstWeekStep>(FIRST_WEEK_STEPS.filter((s) => canMarkStep(s) && has(s)));
  if (!facts) return done;
  const picked = facts.tracked > 0 && facts.tracked >= facts.goal;
  // The prompts a keyword list is for are there: no list is asked for.
  if (facts.keywords || picked) done.add('keywords');
  if (picked) done.add('suggestions');
  if (facts.explored) done.add('explore');
  if (facts.optimized && facts.created && facts.faq) done.add('content');
  if (facts.audited) done.add('audit');
  if (facts.gsc && facts.ga && facts.visits && facts.catalog) done.add('connect');
  if (!onTrial) done.add('plan');
  if (facts.team) done.add('team');
  return done;
}

/** The step after one that is still open, else the first open one; null when all are done. */
export function nextOpenStep(
  steps: readonly FirstWeekStep[],
  done: ReadonlySet<FirstWeekStep>,
  after: FirstWeekStep | null,
): FirstWeekStep | null {
  const from = after ? steps.indexOf(after) + 1 : 0;
  const open = (step: FirstWeekStep) => step !== after && !done.has(step);
  return steps.slice(from).find(open) ?? steps.find(open) ?? null;
}

/** One thing lit on a step's page. */
export interface WeekStop {
  /** Its words: `firstWeek.steps.{step}.stops.{key}`. */
  key: string;
  target: string;
  /** Pressing it goes on; otherwise the person presses Next. */
  press?: true;
  /** Next presses it for them: nothing is tracked, written or run by it. */
  go?: true;
  /** The one button in it whose press goes on, or Enter in its field, when not any part of it. */
  pressOn?: string;
  /** Skip goes on at this stop, past those between. */
  skipTo?: string;
  /** Next presses `pressOn`, under words of its own: fine as it is. */
  fine?: true;
  /** A box to fill in: Next waits for something in it. */
  fill?: true;
  /** Its card to a side of it, off the rest of its window, where there is room. */
  beside?: true;
  /** On a page under the step's own (one audit's result), not on that page itself. */
  under?: true;
  /** Lit under other words when the target isn't there: an example, say. */
  instead?: { key: string; target: string; /** Without waiting for the target. */ now?: true };
  /** Where to go for it from another of the step's pages, when not the step's address. */
  href?: string;
}

const SUGGESTIONS = '/dashboard/prompts/suggestions';
const TRACKED = '/dashboard/prompts/tracked';
const AUDIT = '/dashboard/audit';
const KEYWORDS_WINDOW = '[data-slot="keyword-import-dialog"]';

const CHAT = '/dashboard/chat';
const CHAT_PANEL = '#chat-side-panel';

/** Asks Prompt Suggestions, already open, for its window of the person's own keywords. */
export const OPEN_KEYWORDS_EVENT = 'ansvisor:open-keywords';

/** Where each step is done, and what is lit there, in order. */
export const WEEK_PLACES: Readonly<
  Record<
    FirstWeekStep,
    {
      href: string;
      stops: readonly WeekStop[];
      /** Done midway through its stops: it goes on after the last, not once it is done. */
      whole?: true;
    }
  >
> = {
  tracked: {
    href: TRACKED,
    stops: [
      {
        key: 'asking',
        // The first run's strip; the filters once its answers are in.
        target: '[data-slot="first-run-live"]',
        instead: { key: 'filter', target: '[data-filter-line]' },
      },
      { key: 'open', target: '[data-guide="positions"]', press: true, go: true },
      { key: 'answer', target: '[data-guide="answers"]' },
    ],
  },
  suggestions: {
    href: SUGGESTIONS,
    stops: [
      // Beside it: under it, the card would cover the next questions' +.
      { key: 'pick', target: '[data-guide="pick"]', press: true, beside: true },
      { key: 'count', target: '[data-slot="first-prompts"]' },
      { key: 'more', target: '[data-action="suggestions.findPrompts"]' },
    ],
  },
  keywords: {
    // Opens the window for them.
    href: `${SUGGESTIONS}?keywords=1`,
    stops: [
      { key: 'write', target: `${KEYWORDS_WINDOW} textarea`, fill: true, beside: true },
      { key: 'group', target: '[data-action="suggestions.groupKeywords"]', press: true, go: true },
      { key: 'prompts', target: '[data-action="suggestions.writeKeywordGroups"]', press: true },
    ],
  },
  overview: {
    href: '/dashboard/insights',
    stops: [
      { key: 'score', target: 'main [data-slot="card"]:has([data-slot="kpi-label"])' },
      { key: 'tabs', target: '[data-guide="visibility-tabs"]' },
      {
        key: 'down',
        target: '[data-slot="rivals-card"], [data-testid="moves-card"]',
        // On a new brand's page, before there is a trend to show.
        instead: { key: 'first', target: '[data-slot="first-measurement"]', now: true },
      },
    ],
  },
  explore: {
    href: SUGGESTIONS,
    stops: [
      {
        key: 'find',
        target: '[data-action="suggestions.findPrompts"]:not(:disabled)',
        press: true,
        go: true,
      },
      { key: 'pick', target: '[data-guide="pick"]', press: true, beside: true },
    ],
  },
  content: {
    href: '/dashboard/content',
    stops: [
      { key: 'new', target: '[data-guide="new-opportunities"]' },
      {
        key: 'open',
        target: '[data-guide="opportunity"], [data-action="content.board.open"]',
        press: true,
        go: true,
      },
      // In the opportunity's own panel.
      { key: 'brief', target: '[data-guide="opportunity-brief"]' },
      { key: 'send', target: '[data-guide="opportunity-more"]' },
      { key: 'write', target: '[data-guide="opportunity-write"]', press: true },
    ],
  },
  audit: {
    href: AUDIT,
    whole: true,
    stops: [
      {
        key: 'run',
        // With pages audited, Overview has a button to the field instead.
        target: '[data-guide="audit-run"], [data-action="audit.open_run"]',
        press: true,
        pressOn: '[data-action="audit.run"]',
      },
      {
        key: 'open',
        target:
          '[data-guide="audit-result"], [data-tab="pages"]:not([aria-selected="true"]):not([data-empty])',
        press: true,
        go: true,
        pressOn: '[data-guide="audit-result"]',
        instead: { key: 'example', target: '[data-guide="audit-run"]:not([data-busy])' },
      },
      {
        key: 'score',
        target: '[data-guide="audit-score"]',
        under: true,
        // The page couldn't be read.
        instead: { key: 'example', target: '[data-testid="audit-failed"]' },
      },
      {
        key: 'fixes',
        target: '[data-guide="audit-fixes"], [data-guide="audit-categories"]',
        under: true,
      },
      {
        key: 'bulk',
        target: '[data-guide="audit-ticks"], [data-tab="issues"]:not([aria-selected="true"])',
        href: `${AUDIT}?tab=issues`,
      },
    ],
  },
  connect: {
    href: '/dashboard/settings/integrations',
    stops: [
      { key: 'search', target: '[data-integration-tile="google-search-console"]' },
      { key: 'analytics', target: '[data-integration-tile="google-analytics"]' },
      { key: 'catalog', target: '[data-integration-tile="product-catalog"]' },
      { key: 'visits', target: '[data-menu-row="/dashboard/traffic"]', beside: true },
    ],
  },
  chat: {
    // A page whose own questions the panel offers.
    href: TRACKED,
    stops: [
      {
        key: 'ask',
        target: '[data-action="panel.open"][aria-pressed="false"]',
        press: true,
        go: true,
      },
      {
        key: 'question',
        target: `${CHAT_PANEL} [data-action="panel.suggestion"]`,
        press: true,
        beside: true,
        skipTo: 'mode',
      },
      // Asking uses the plan's AI: pressed by the person alone.
      {
        key: 'send',
        target: `${CHAT_PANEL} [data-action="composer.send"]`,
        press: true,
        beside: true,
        skipTo: 'mode',
      },
      // Under an answer that is finished.
      { key: 'answer', target: `${CHAT_PANEL} [data-action="answer.copy"]`, beside: true },
      // Chat alone, with the person's chats, from the top of the menu; then back to the pages.
      { key: 'mode', target: '[data-mode="chat"]', press: true, go: true, beside: true },
      {
        key: 'back',
        target: '[data-mode="workspace"]',
        press: true,
        go: true,
        beside: true,
        under: true,
      },
    ],
  },
  menu: {
    href: TRACKED,
    stops: [
      {
        key: 'edit',
        target: '[data-action="menu.edit"][aria-pressed="false"]',
        press: true,
        go: true,
        beside: true,
      },
      {
        key: 'hide',
        // One row as the example; the line under the menu once that one is hidden.
        target: `[data-menu-row="${AUDIT}"]:has([data-action="menu.hide"]), [data-slot="menu-editing"]`,
        press: true,
        pressOn: '[data-slot="menu-editing"] button',
        fine: true,
        beside: true,
      },
    ],
  },
  plan: {
    href: '/dashboard/settings/billing',
    stops: [
      { key: 'now', target: '[data-slot="plan-summary"]' },
      { key: 'choose', target: '[data-guide="plan-cards"]' },
    ],
  },
  team: {
    href: '/dashboard/settings/team',
    stops: [
      { key: 'invite', target: '[data-guide="invite"]:not(:disabled)', press: true, go: true },
      { key: 'form', target: '[data-guide="invite-form"]', beside: true },
    ],
  },
};

/** Where the team is with the new Chat on. */
export const TEAM_WITH_ROLES = '/dashboard/settings/roles-access';

/** Whether the page on screen is the step's own: `/dashboard/prompts` alone opens on Tracked. */
export function onStepHome(step: FirstWeekStep, pathname: string): boolean {
  const path = WEEK_PLACES[step].href.split('?')[0];
  return (
    pathname === path ||
    (path === TRACKED && pathname === '/dashboard/prompts') ||
    (step === 'team' && pathname === TEAM_WITH_ROLES)
  );
}

/** Or one under it that its stops go through: an audit's result, Chat's own page. */
export const onWeekPage = (step: FirstWeekStep, pathname: string): boolean =>
  onStepHome(step, pathname) ||
  (step === 'audit' && pathname.startsWith(`${AUDIT}/`)) ||
  (step === 'chat' && (pathname === CHAT || pathname.startsWith(`${CHAT}/`)));

/**
 * Which steps go under "More": those past the bar's room, by their widths in
 * order. The one the person is on always shows.
 */
export function stepsUnderMore(
  widths: readonly number[],
  room: number,
  current: number,
  more: number,
): number[] {
  const all = widths.reduce((sum, width) => sum + width, 0);
  if (all <= room) return [];
  let left = room - more - (widths[current] ?? 0);
  let full = false;
  return widths.flatMap((width, i) => {
    if (i === current) return [];
    full ||= width > left;
    if (full) return [i];
    left -= width;
    return [];
  });
}
