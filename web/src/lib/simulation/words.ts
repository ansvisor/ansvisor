import type { Job } from './jobs';
import type { useTranslations } from 'next-intl';
import { PAGE_SAYS, type NeedsBySays } from './page-facts';
import type { PageSays, ResultNeed, SimulationReason, StageSummary, WordedReason } from './results';
import type { WhatIfId } from './what-if';

/** Texts of a result that its screen and its downloads both say. */

export type SimulationText = ReturnType<typeof useTranslations<'simulation'>>;

const labelOf = (needs: readonly ResultNeed[], id?: string) =>
  needs.find((n) => n.id === id)?.label ?? '';

/** Why a customer didn't end up with the brand. */
export const reasonText = (
  t: SimulationText,
  reason: SimulationReason,
  needs: readonly ResultNeed[],
) => t(`results.reasons.${reason.key}`, { need: labelOf(needs, reason.needId) });

/** The same where the reason brings its need's words with it. */
export const wordedReason = (t: SimulationText, { key, need }: WordedReason) =>
  t(`results.reasons.${key}`, { need: need ?? '' });

/** One change to the answers, as its tick says it. */
export const changeText = (t: SimulationText, id: WhatIfId, needs: readonly ResultNeed[]) =>
  id === 'name' || id === 'recommend' || id === 'first'
    ? t(`whatIf.options.${id}`)
    : t('whatIf.options.need', { need: labelOf(needs, id.slice('need:'.length)) });

/**
 * The most common reasons, the others added up in one line of their own, so
 * that the list always comes to everyone. A single one left keeps its words.
 */
export function topReasons<T extends { count: number }>(
  reasons: readonly T[],
  most: number,
  missed: number,
): { top: T[]; rest: number } {
  const top = reasons.length === most + 1 ? [...reasons] : reasons.slice(0, most);
  return { top, rest: missed - top.reduce((sum, r) => sum + r.count, 0) };
}

type Count = (n: number) => string;

/** Who read what. */
export const readByText = (t: SimulationText, { agents, prompts, platforms }: StageSummary) =>
  t('results.readBy', { agents, prompts, platforms });

/** In how many of a stage's decisions the brand came out. */
export const headlineText = (
  t: SimulationText,
  { stage, own, decisions }: StageSummary,
  number: Count,
) =>
  own
    ? t(`results.${stage}.headline`, { own: number(own), all: number(decisions) })
    : t(`results.${stage}.none`, { all: number(decisions) });

/** How many different agents those came from, and who came out most. */
export const headlineDetail = (
  t: SimulationText,
  { own, ownAgents, rival }: StageSummary,
  number: Count,
) =>
  [
    own > 0 && t('results.byAgents', { count: ownAgents }),
    rival && t('results.rivalTimes', { name: rival.name, times: number(rival.times) }),
  ]
    .filter(Boolean)
    .join(' ');

/** What a job is about: what the answers leave out, or where they say the brand falls short. */
export const jobText = (t: SimulationText, { unsaid, unmet }: Job) =>
  unsaid.length
    ? t('jobs.unsaid', { needs: unsaid.join(', ') })
    : t('jobs.unmet', { needs: unmet.join(', ') });

/** What to do on a page that was read, a sentence for each thing it says; `leave` those said elsewhere. */
export const pageSteps = (t: SimulationText, says: NeedsBySays, leave: PageSays[] = []) =>
  PAGE_SAYS.filter((key) => says[key].length && !leave.includes(key)).map((key) =>
    t(`jobs.page.${key}`, { needs: says[key].join(', ') }),
  );

/** What to do about a job's page, as far as it is known. */
export function jobSteps(t: SimulationText, { url, state, says }: Job): string[] {
  if (state === 'gone') return [t('results.page.gone')];
  if (state === 'unread') return [`${t('results.page.unread')} ${t('jobs.check')}`];
  const steps = says ? pageSteps(t, says) : [];
  return steps.length ? steps : [t(url ? 'jobs.check' : 'jobs.noPage')];
}

/** The prompts a job is for: the first in words, the others as a number. */
export const jobPrompts = (
  t: SimulationText,
  { prompts: [first, ...more] }: Pick<Job, 'prompts'>,
) => (more.length ? t('jobs.prompts', { prompt: first, count: more.length }) : first);
