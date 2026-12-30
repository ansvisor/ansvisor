import type { useTranslations } from 'next-intl';
import type { ResultNeed, SimulationReason, WordedReason } from './results';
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
