import { orderPlatforms, defaultPlatforms, CUSTOMERS } from './setup';
import type { SimulationChoice, SimulationPrompt, SimulationSetup } from './setup';

/** A start asked for in words, by an app or in Chat, against the set-up. */
export interface AskedStart {
  prompts: SimulationPrompt[];
  /** Ids that name no active prompt of the brand. */
  unknown: string[];
  /** Platforms asked for that no prompt of the brand is tracked on. */
  untracked: string[];
  choice: SimulationChoice;
}

/** The platforms: those asked for, else the last ones picked, else the usual first ones. */
export function askedStart(
  setup: SimulationSetup,
  promptIds: readonly string[],
  platforms?: readonly string[],
): AskedStart {
  const ids = [...new Set(promptIds)];
  const byId = new Map(setup.prompts.map((p) => [p.id, p]));
  const kept = (setup.chosen?.platforms ?? []).filter((id) => setup.platforms.includes(id));
  const wanted = platforms?.length
    ? [...new Set(platforms)]
    : kept.length
      ? kept
      : defaultPlatforms(setup.platforms);
  const prompts = ids.flatMap((id) => byId.get(id) ?? []);
  return {
    prompts,
    unknown: ids.filter((id) => !byId.has(id)),
    untracked: wanted.filter((id) => !setup.platforms.includes(id)),
    choice: {
      prompts: prompts.map((p) => p.id),
      platforms: orderPlatforms(wanted),
      customers: CUSTOMERS,
      personasOff: setup.chosen?.personasOff ?? [],
    },
  };
}
