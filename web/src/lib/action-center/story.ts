import type { Signal } from '@/lib/signals/map';
import { OPEN_ACTION_STATUSES } from './registry';
import { signalWhereValue } from '@/lib/signals/detail';
import { SIGNAL_KINDS, isSignalKind } from '@/lib/signals/registry';
import { platformName } from '@/lib/signals/names';
import { affectedOf, bareUrl, hostOf, type Affected } from './affected';
import { removedOnly } from './entity-counts';
import {
  GAP_STEP_POINTS,
  GOAL_DAYS,
  goalStart,
  goalTarget,
  isTopicRate,
  topicGoal,
  type GoalEvent,
} from './goal';

/**
 * "Why this action?" and "Goal" written from the action's own data (AC-003):
 * which prompts or pages, on which platforms, between which days, and what
 * counts as done by when. "Citations you held consistently are gone." names
 * nothing; "7 prompts in AI Rank Tracker lost their citations to acme.com on
 * ChatGPT and Gemini between Oct 2 and Oct 9." does.
 *
 * Sentences follow the evidence rather than the action's kind: sixty-six
 * kinds rest on a handful of situations (a citation lost, a gap, a
 * competitor ahead, traffic falling, an audit finding), each told by a
 * family of sentences in actionsPage.drawer.story.
 */

export type StoryFamily =
  | 'citationLoss'
  | 'citationGap'
  | 'citationGain'
  | 'visibilityLoss'
  | 'visibilityGap'
  | 'visibilityGain'
  | 'mentionLoss'
  | 'mentionGap'
  /** Sites AI answers cite that don't name the brand, or name it without a link. */
  | 'sourcePresence'
  | 'sourceLinks'
  | 'competitorBehind'
  | 'competitorAhead'
  | 'trafficLoss'
  | 'trafficGap'
  | 'trafficGain'
  | 'searchLoss'
  | 'searchGap'
  | 'technicalIssue'
  /** AI visitors landing on pages that don't exist (AT-012, AT-013). */
  | 'brokenLinks'
  /** Cited pages no AI search bot read in 30 days (AT-011, AT-013). */
  | 'uncrawledPages';

type Translator = (key: string, values?: Record<string, string | number>) => string;

export interface StoryFormat {
  /** "Oct 9", in the reader's language. */
  day: (date: Date) => string;
  /** "ChatGPT, Gemini, and AIO", in the reader's language. */
  list: (items: string[]) => string;
}

/** Names listed before "and n more". */
const LIST_MAX = 3;

/** Families told about pages first; the rest about prompts first. */
const PAGE_FIRST: readonly StoryFamily[] = [
  'trafficLoss',
  'trafficGap',
  'trafficGain',
  'searchLoss',
  'searchGap',
  'technicalIssue',
  'brokenLinks',
  'uncrawledPages',
];

/** Sites AI answers cite where the brand is never, or rarely, named. */
const SOURCE_PRESENCE_KINDS: readonly string[] = [
  'third_party_presence_gap',
  'competitor_cited_source',
  'competitor_winning_source',
  'authority_citation_gap',
];

/** Pages people visit that got no AI visit at all (server page-opportunities.js). */
const NO_AI_VISITS_KIND = 'page_opportunity';

/** Brand-wide rates, in percent, whose before and after the sentence can quote. */
const RATE_KINDS = ['sharp_drop', 'visibility_slipping'];

/** A broken-pages signal whose every page the site reads found, none an AI visitor (#3523). */
function foundBySiteRead(signal: Pick<Signal, 'payload'>): boolean {
  const targets = signal.payload?.targets;
  return (
    Array.isArray(targets) &&
    targets.length > 0 &&
    targets.every(
      (target) =>
        !!target &&
        typeof target === 'object' &&
        (target as { foundBy?: unknown }).foundBy === 'site_read',
    )
  );
}

/** The situation one signal describes. */
export function storyFamily(signal: Pick<Signal, 'category' | 'kind'>): StoryFamily {
  // Technical, but found on the AI Traffic page, not by Site Audit.
  if (signal.kind === 'broken_citation_target') return 'brokenLinks';
  if (signal.kind === 'cited_page_uncrawled') return 'uncrawledPages';
  // About the sites, not the prompts whose answers cite them.
  if (signal.kind === 'third_party_citation_gap') return 'sourceLinks';
  if (SOURCE_PRESENCE_KINDS.includes(signal.kind)) return 'sourcePresence';
  // Good pages AI sends nobody to: a gap, though the finding reads as good news.
  if (signal.kind === NO_AI_VISITS_KIND) return 'trafficGap';
  const meta = isSignalKind(signal.kind) ? SIGNAL_KINDS[signal.kind] : null;
  const state = meta?.stateKey ?? 'gap';
  const group = meta?.positive
    ? 'gain'
    : state === 'issue'
      ? 'issue'
      : state === 'lost' || state === 'dropped' || state === 'slipping'
        ? 'loss'
        : 'gap';

  switch (signal.category) {
    case 'citation':
      return group === 'gain' ? 'citationGain' : group === 'loss' ? 'citationLoss' : 'citationGap';
    case 'mention':
      return group === 'gain' ? 'visibilityGain' : group === 'loss' ? 'mentionLoss' : 'mentionGap';
    case 'competitor':
      return group === 'gain' ? 'competitorAhead' : 'competitorBehind';
    case 'traffic':
      // Search Console findings are about Google search, not AI visits.
      if (signal.kind.startsWith('gsc_')) return group === 'loss' ? 'searchLoss' : 'searchGap';
      return group === 'gain' ? 'trafficGain' : group === 'loss' ? 'trafficLoss' : 'trafficGap';
    case 'technical':
      return 'technicalIssue';
    default:
      return group === 'gain'
        ? 'visibilityGain'
        : group === 'loss'
          ? 'visibilityLoss'
          : 'visibilityGap';
  }
}

/** The family most of the signals share; on a tie, the first signal's. */
function leadFamily(signals: Signal[]): StoryFamily {
  const counts = new Map<StoryFamily, number>();
  for (const signal of signals) {
    const family = storyFamily(signal);
    counts.set(family, (counts.get(family) ?? 0) + 1);
  }
  let lead = storyFamily(signals[0]);
  for (const [family, count] of counts) if (count > counts.get(lead)!) lead = family;
  return lead;
}

interface Subject {
  entity: 'prompts' | 'pages' | 'topics' | 'sources';
  count: number;
  /** The one item's name, when there is only one. */
  label: string | null;
}

/**
 * What the sentence is about: the prompts, the pages, the topics or the
 * sites. A group that counts its prompts without naming them still gives the
 * sentence its number, though the Affected list has no rows for it. A topic's
 * or a site's own count doesn't: the topic's was saved with the finding, and
 * one prompt's answers cite many sites.
 */
function subjectOf(
  affected: Affected,
  family: StoryFamily,
  signals: Signal[],
  payload: Record<string, unknown>,
): Subject | null {
  if (family === 'sourcePresence' || family === 'sourceLinks') {
    return affected.sourceTotal > 0
      ? {
          entity: 'sources',
          count: affected.sourceTotal,
          label: affected.sourceTotal === 1 ? (affected.sources[0] ?? null) : null,
        }
      : null;
  }
  // Never more than the action still counts: what was removed since is out.
  const left =
    payload.targetEntity === 'prompts' && typeof payload.targetCount === 'number'
      ? payload.targetCount
      : Infinity;
  const recorded = Math.max(
    0,
    ...signals.map((signal) => {
      if (['topics', 'sources'].includes(String(signal.payload?.entity))) return 0;
      const value = signalWhereValue(signal, 'prompts');
      return value?.type === 'prompts' && value.items.length === 0 ? value.total : 0;
    }),
  );
  const unnamed = Math.min(recorded, left);
  const prompts: Subject | null =
    affected.promptTotal > 0
      ? {
          entity: 'prompts',
          count: affected.promptTotal,
          label: affected.promptTotal === 1 ? (affected.prompts[0]?.text ?? null) : null,
        }
      : unnamed > 0
        ? { entity: 'prompts', count: unnamed, label: null }
        : null;
  // A page by its address without the scheme: a third-party page keeps its site.
  const pages: Subject | null =
    affected.pageTotal > 0
      ? {
          entity: 'pages',
          count: affected.pageTotal,
          label: affected.pageTotal === 1 ? bareUrl(affected.pages[0]?.url ?? '') || null : null,
        }
      : null;
  const topics: Subject | null =
    affected.topics.length > 0
      ? {
          entity: 'topics',
          count: affected.topics.length,
          label: affected.topics.length === 1 ? affected.topics[0] : null,
        }
      : null;
  return PAGE_FIRST.includes(family) ? (pages ?? prompts ?? topics) : (prompts ?? pages ?? topics);
}

/** "a, b, c and 2 more". */
function listOf(items: string[], t: Translator, format: StoryFormat): string {
  const shown = items.slice(0, LIST_MAX);
  const rest = items.length - shown.length;
  return format.list(rest > 0 ? [...shown, t('more', { count: rest })] : shown);
}

/** A calendar date ("2026-11-09") as that day where the reader is. */
function calendarDay(value: string): Date {
  const [year, month, day] = value.slice(0, 10).split('-').map(Number);
  // Noon, not midnight: the same day wherever it is written out — the
  // reader's zone in the drawer, UTC in the API's export (AC-005).
  return new Date(year, month - 1, day, 12);
}

export interface ActionStory {
  family: StoryFamily;
  why: string;
  goal: string;
  /** The day the goal is set for: the due date, or 30 days after work starts (goalStart). */
  goalDate: Date;
}

/**
 * Whether an open action's goal date has passed (UX audit AC-21, decision
 * D9): the day is before today. It is flagged, never moved: once work has
 * started (or a due date is set) the date stays, so a missed goal stays visible and the scorecard keeps it.
 */
export function goalDatePassed(
  story: Pick<ActionStory, 'goalDate'> | null,
  status: string,
  now: Date = new Date(),
): boolean {
  if (!story || !(OPEN_ACTION_STATUSES as readonly string[]).includes(status)) return false;
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  return story.goalDate.getTime() < today.getTime();
}

/**
 * The action's Why and Goal from its signals and what they affect. Null for
 * an action no signal supports (one a person sent): it carries its own.
 */
export function actionStory(
  {
    signals,
    createdAt,
    status,
    events,
    dueDate,
    payload = {},
    affected: shown,
  }: {
    /** The signals the Affected list was built from. */
    signals: Signal[];
    createdAt: string;
    /** Its status and History, oldest first: whether and when work started. */
    status?: string;
    events?: readonly GoalEvent[];
    dueDate: string | null;
    /** The action as it reads now (AC-009): what was removed since isn't told. */
    payload?: Record<string, unknown>;
    /**
     * The Affected tab's set (affectedOf over every evidence signal, the
     * action's kept rows and its removals). Given, the counts, the goal's
     * "N of M" are told from it, so they match the tab and the
     * title (UX audit AC-20, AC-23); without it, from the lead family alone.
     */
    affected?: Affected;
  },
  t: Translator,
  format: StoryFormat,
): ActionStory | null {
  if (signals.length === 0) return null;
  const family = leadFamily(signals);
  // Told from the lead family's signals alone, so the counts match the verb:
  // a competitor's prompts are not "lost citations".
  const mine = signals.filter((signal) => storyFamily(signal) === family);
  const affected = shown ?? affectedOf(mine, removedOnly(payload));
  const subject = subjectOf(affected, family, mine, payload);

  // The subject: "7 prompts in AI Rank Tracker". No estimated AI searches
  // (owner, 2026-12-14): the Affected tab gives each prompt's Demand level.
  let named = '';
  if (subject?.entity === 'topics') {
    named = subject.label
      ? t('subject.topic', { label: subject.label })
      : t('subject.topics', { count: subject.count });
  } else if (subject) {
    // A site by its address, as a page.
    named = subject.label
      ? t(subject.entity === 'prompts' ? 'subject.prompt' : 'subject.page', {
          label: subject.label,
        })
      : t(`subject.${subject.entity}`, { count: subject.count });
  }
  if (subject?.entity === 'prompts') {
    // "in AI Rank Tracker" only when every signal is about that one topic, or
    // when the prompts are a topic's, counted rather than named.
    const first = mine[0].where.topics;
    const shared =
      first.length === 1 &&
      mine.every(
        (signal) => signal.where.topics.length === 1 && signal.where.topics[0] === first[0],
      )
        ? first[0]
        : null;
    const topic =
      shared ??
      (affected.prompts.length === 0 && affected.topics.length === 1 ? affected.topics[0] : null);
    if (topic) named += t('subject.inTopic', { topic });
  }

  // Where: the engines, and the brand's domain for a lost citation.
  const platforms = [...new Set(affected.platforms.map(platformName))];
  const platformsText =
    platforms.length > 0 ? t('platforms', { list: listOf(platforms, t, format) }) : '';
  const domains = [
    ...new Set(affected.lostPages.map(hostOf).filter((host): host is string => !!host)),
  ];
  const domainText = domains.length === 1 ? t('domain', { domain: domains[0] }) : '';

  // When: the days these signals were raised. Not when they were last seen:
  // a lasting finding is seen again every night.
  const times = mine.map((signal) => new Date(signal.detectedAt).getTime()).filter(Number.isFinite);
  let whenText = '';
  if (times.length > 0) {
    const from = format.day(new Date(Math.min(...times)));
    const to = format.day(new Date(Math.max(...times)));
    whenText = from === to ? t('when.day', { day: from }) : t('when.range', { from, to });
  }

  // How much: a brand-wide rate, or the pages' AI visits.
  let fromText = '';
  let rateFrom = '';
  const rate = mine.length === 1 && RATE_KINDS.includes(mine[0].kind) ? mine[0] : null;
  if (rate && rate.previousValue !== null && rate.currentValue !== null) {
    rateFrom = String(rate.previousValue);
    fromText = t('fromToRate', { from: rate.previousValue, to: rate.currentValue });
  }
  const visits = affected.pages.length > 0 && affected.pages.length === affected.pageTotal;
  const counted = visits && affected.pages.every((p) => p.sessions !== null && p.before !== null);
  const before = counted ? affected.pages.reduce((sum, p) => sum + (p.before ?? 0), 0) : null;
  const now = counted ? affected.pages.reduce((sum, p) => sum + (p.sessions ?? 0), 0) : null;
  if (!rate && before !== null && now !== null && family.startsWith('traffic')) {
    fromText = t('fromToVisits', { before, now });
  }

  const competitors = affected.competitors;
  const competitorText =
    competitors.length > 0 ? listOf(competitors, t, format) : t('competitorUnnamed');
  const issues = [...new Set(affected.pages.flatMap((page) => page.issues))];
  const issuesText = issues.length > 0 ? t('issues', { list: listOf(issues, t, format) }) : '';

  // The goal: how many, by when (goal.ts).
  const target = goalTarget(family, subject?.count ?? 0);
  let scopeText = '';
  if (subject) {
    if (subject.count === 1 || subject.entity === 'topics') {
      scopeText = named;
    } else {
      const noun = t(`noun.${subject.entity}`, { count: subject.count });
      scopeText =
        target >= subject.count
          ? t('scope.all', { count: subject.count, noun })
          : t('scope.some', { target, count: subject.count, noun });
    }
  }
  const goalDate = dueDate
    ? calendarDay(dueDate)
    : new Date(goalStart({ status, createdAt }, events).getTime() + GOAL_DAYS * 86_400_000);

  const values = {
    subject: named,
    // Verb agreement: topics read as "prompts in …", plural.
    count: subject ? (subject.entity === 'topics' ? 2 : subject.count) : 0,
    entity: subject?.entity ?? 'prompts',
    domain: domainText,
    platforms: platformsText,
    when: whenText,
    fromTo: fromText,
    competitor: competitorText,
    named: competitors.length > 0 ? 'yes' : 'no',
    competitors: Math.max(1, competitors.length),
    issues: issuesText,
    scope: scopeText,
    date: format.day(goalDate),
    hasFrom: rateFrom ? 'yes' : 'no',
    from: rateFrom,
    hasVisits: before !== null && now !== null ? 'yes' : 'no',
    before: before ?? 0,
    now: now ?? 0,
  };
  // A topic's finding is a rate, told with its own numbers: one topic's
  // before, now and goal; several topics have no one rate, so none is given.
  if (subject?.entity === 'topics' && mine.every(isTopicRate)) {
    const topicStem = family === 'visibilityLoss' ? 'topicLoss' : 'topicGap';
    const rates = subject.count === 1 ? topicGoal(mine[0]) : null;
    const told = {
      ...values,
      hasRate: rates ? 'yes' : 'no',
      now: rates?.now ?? 0,
      target: rates?.target ?? 0,
      points: GAP_STEP_POINTS,
      fromTo:
        rates && rates.before !== null
          ? t('fromToRate', { from: rates.before, to: rates.now })
          : '',
    };
    return {
      family,
      why: t(`why.${topicStem}`, told),
      goal: t(`goal.${topicStem}`, told),
      goalDate,
    };
  }
  // Broken pages only the site reads found (#3523): no AI visitor landed on
  // them, so the sentence says the last read found them gone.
  const stem = family === 'brokenLinks' && mine.every(foundBySiteRead) ? 'brokenLinksRead' : family;
  let key: string = subject ? stem : `${stem}All`;
  // A site finding that names no site reads as any citation gap.
  if (!subject && family.startsWith('source')) key = 'citationGapAll';
  // Pages with no AI visit at all: the goal is the first ones.
  if (subject?.entity === 'pages' && mine.every((signal) => signal.kind === NO_AI_VISITS_KIND)) {
    key = 'noAiVisits';
  }
  // Sites whose answers name the brand now and then: rarely, not never.
  const rare =
    family === 'sourcePresence' && mine.every((s) => s.kind === 'authority_citation_gap');
  const whyKey = rare && subject ? 'sourceRare' : key;
  return { family, why: t(`why.${whyKey}`, values), goal: t(`goal.${key}`, values), goalDate };
}
