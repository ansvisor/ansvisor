import type { PlaybookPhaseStatus } from '@/lib/playbooks/state';

/**
 * The stripe along the top of a phase card on Action Center › Playbook, in
 * the Visibility Overview's KPI palette (KPI_TREND_TINTS): green once every
 * step is done, amber while it is under way (a step done, or the phase the
 * playbook is on), the neutral colour before it starts.
 */
export type PlaybookPhaseTone = 'good' | 'neutral' | 'none';

export function playbookPhaseTone(
  phase: Pick<PlaybookPhaseStatus, 'complete' | 'steps'>,
  current: boolean,
): PlaybookPhaseTone {
  if (phase.complete === phase.steps.length) return 'good';
  if (phase.complete > 0 || current) return 'neutral';
  return 'none';
}
