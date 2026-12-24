import { PLATFORM_LABELS } from '@/config/platform-labels';

/** What Run All's confirm reads of a prompt (getBrandPrompts). */
export interface RunAllPrompt {
  platforms: string[];
  models: string[];
  regions: string[];
}

/** What Run All asks: its prompts, the platforms they are on, and the most answers it asks for. */
export interface RunAllScope {
  prompts: number;
  /** The platforms and API models, by name, in the order first met. */
  platforms: string[];
  /**
   * One per prompt × platform × location, as the tracking worker counts its
   * tasks; a platform that can't answer in a location skips it, so "up to".
   */
  answers: number;
}

/**
 * Counts what Run All (self-host) would ask now (UX-14), from the brand's
 * active prompts: every prompt on each of its platforms and API models, in
 * each of its locations (none is one untargeted answer).
 */
export function runAllScope(prompts: RunAllPrompt[]): RunAllScope {
  const names = new Set<string>();
  let answers = 0;
  for (const prompt of prompts) {
    const asked = [...prompt.platforms, ...prompt.models];
    for (const id of asked) names.add(PLATFORM_LABELS[id] ?? id);
    answers += asked.length * Math.max(1, prompt.regions.length);
  }
  return { prompts: prompts.length, platforms: [...names], answers };
}
