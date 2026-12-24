/**
 * "How to find the best prompts": the Prompts page's guide (the (i) beside
 * its title), ten steps in the approved mockup's order. Each step opens where
 * it's done, in place; a step is ticked when the brand's data already shows
 * it (getting_started_facts, the read Today's Getting started makes). So the
 * guide can be finished (UX-11), a person can skip any step, and mark done
 * the one the data can't show (More tracking); both are kept per brand in
 * getting_started_steps, under a `prompts_guide_` key. The coming-soon steps
 * aren't counted.
 */

import type { GettingStartedFacts } from '@/lib/getting-started/steps';
import { ADD_TRACKING_HREF } from '@/lib/billing/add-on-links';
import { sectionFor } from '@/lib/prompts-routes';

export type PromptsGuideStepKey =
  | 'gsc'
  | 'ga'
  | 'trafficCode'
  | 'suggestions'
  | 'content'
  | 'optimize'
  | 'audit'
  | 'moreTracking'
  | 'mentions'
  | 'ads';

export interface PromptsGuideStep {
  key: PromptsGuideStepKey;
  /** Where its button goes; null while the step is coming soon (no button). */
  href: string | null;
}

const INTEGRATIONS_HREF = '/dashboard/settings/integrations';

export const PROMPTS_GUIDE_STEPS: readonly PromptsGuideStep[] = [
  { key: 'gsc', href: INTEGRATIONS_HREF },
  { key: 'ga', href: INTEGRATIONS_HREF },
  // AI Traffic has no address that opens its code dialog: its page shows the
  // code's banner itself while the code isn't seen on the site.
  { key: 'trafficCode', href: '/dashboard/traffic' },
  { key: 'suggestions', href: sectionFor('all', 'suggestions').href },
  { key: 'content', href: '/dashboard/content' },
  { key: 'optimize', href: '/dashboard/content/editor' },
  { key: 'audit', href: '/dashboard/audit' },
  { key: 'moreTracking', href: ADD_TRACKING_HREF },
  { key: 'mentions', href: null },
  { key: 'ads', href: null },
];

/**
 * The one tab every step opens in (UX-11): a step's page replaces the last
 * one there, so the guide stays open beside it without a new tab per step.
 */
export const GUIDE_STEP_TARGET = 'ansvisor-prompts-guide';

/** The steps the guide counts: every one but the coming-soon ones. */
export const PROMPTS_GUIDE_COUNTED: readonly PromptsGuideStep[] = PROMPTS_GUIDE_STEPS.filter(
  (step) => step.href !== null,
);

/** Steps the data never shows as done: a person marks them done instead of skipping. */
export const PROMPTS_GUIDE_MARKED: ReadonlySet<PromptsGuideStepKey> = new Set(['moreTracking']);

/**
 * The getting_started_steps key a step's skip or mark is kept under: snake
 * case, within the table's `^[a-z_]{1,40}$`, apart from Getting started's own.
 */
export function promptsGuideRecordKey(key: PromptsGuideStepKey): string {
  return `prompts_guide_${key.replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`)}`;
}

/** Whether a key is one of the guide's counted steps, as a write is checked. */
export function isPromptsGuideStep(key: string): key is PromptsGuideStepKey {
  return PROMPTS_GUIDE_COUNTED.some((step) => step.key === key);
}

/**
 * The steps the brand's data shows as done:
 * - Search Console, Analytics: connected and mapped to the brand.
 * - AI traffic code: a visit from an AI assistant was logged.
 * - Suggestions: a prompt tracked from a suggestion, or any active prompt.
 * - Content: content created from a suggestion, or an Editor draft made.
 * - Optimize: an Editor draft of an existing page made ready or published.
 * - Audit: a Site Audit a person ran finished.
 * More tracking and the coming-soon steps aren't shown by the data.
 */
export function promptsGuideDone(facts: GettingStartedFacts | null): Set<PromptsGuideStepKey> {
  const done = new Set<PromptsGuideStepKey>();
  if (!facts) return done;
  if (facts.gsc) done.add('gsc');
  if (facts.ga) done.add('ga');
  if (facts.firstVisit) done.add('trafficCode');
  if (facts.dataTracked > 0 || facts.topicPrompts.some((n) => n > 0)) done.add('suggestions');
  if (facts.contentCreated > 0 || facts.draftsCreated > 0) done.add('content');
  if (facts.draftsOptimized > 0) done.add('optimize');
  if (facts.audits > 0) done.add('audit');
  for (const key of PROMPTS_GUIDE_MARKED) {
    if (facts.records[promptsGuideRecordKey(key)] === 'done') done.add(key);
  }
  return done;
}

/** The steps a person skipped (and that aren't done). */
export function promptsGuideSkipped(facts: GettingStartedFacts | null): Set<PromptsGuideStepKey> {
  const skipped = new Set<PromptsGuideStepKey>();
  if (!facts) return skipped;
  const done = promptsGuideDone(facts);
  for (const { key } of PROMPTS_GUIDE_COUNTED) {
    if (!done.has(key) && facts.records[promptsGuideRecordKey(key)] === 'skipped') {
      skipped.add(key);
    }
  }
  return skipped;
}

/** How far the guide has got: counted steps done or skipped, and whether that's all of them. */
export function promptsGuideProgress(
  done: ReadonlySet<PromptsGuideStepKey>,
  skipped: ReadonlySet<PromptsGuideStepKey>,
): { complete: number; total: number; finished: boolean } {
  const total = PROMPTS_GUIDE_COUNTED.length;
  const complete = PROMPTS_GUIDE_COUNTED.filter(
    ({ key }) => done.has(key) || skipped.has(key),
  ).length;
  return { complete, total, finished: complete === total };
}
