import type { Job } from './jobs';
import type { useTranslations } from 'next-intl';
import type { ResultNeed, SimulationReason, StageSummary, WordedReason } from './results';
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

/** The prompts a job is for: the first in words, the others as a number. */
export const jobPrompts = (t: SimulationText, { prompts: [first, ...more] }: Job) =>
  more.length ? t('jobs.prompts', { prompt: first, count: more.length }) : first;
