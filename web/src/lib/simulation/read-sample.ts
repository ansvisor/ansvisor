import { getTranslations } from 'next-intl/server';
import { isCloud } from '@/config/plans';
import { EARLY_ACCESS } from './access';
import { simulationEnabled } from './flag';
import { simulationClosed } from './read-access';
import type { SampleWords } from './sample';

/**
 * Whether the signed-in person's workspace looks at the example (sample.ts) in
 * place of its own simulations: in early access on the cloud, until staff open
 * it, and for everyone while SIMULATION_ENABLED is off.
 */
export async function isEarly(): Promise<boolean> {
  if (!EARLY_ACCESS || !isCloud()) return false;
  return !simulationEnabled() || (await simulationClosed()) === 'not_open';
}

/** The example's words and its day; null where the workspace has its own simulations. */
export async function sampleIfEarly(): Promise<{ w: SampleWords; now: number } | null> {
  if (!(await isEarly())) return null;
  const t = await getTranslations('simulation.sample');
  return {
    w: {
      topic: (key) => t(`topics.${key}`),
      prompt: (key) => t(`prompts.${key}`),
      waiting: (key) => t(`waiting.${key}`),
      question: (key) => t(`questions.${key}`),
      search: (key) => t(`searches.${key}`),
      need: (key) => t(`needs.${key}`),
      persona: (key) => t(`personas.${key}.name`),
      about: (key) => t(`personas.${key}.about`),
    },
    now: Date.now(),
  };
}
