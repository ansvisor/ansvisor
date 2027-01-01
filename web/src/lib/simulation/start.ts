import { orderPlatforms, defaultPlatforms, CUSTOMERS } from './setup';
import type { SimulationChoice, SimulationPrompt, SimulationSetup } from './setup';

/** A start asked for in words, by an app or in Chat, against the set-up. */
export interface AskedStart {
  /** Each prompt once for each of its countries that is run. */
  prompts: SimulationPrompt[];
  /** Ids that name no active prompt of the brand. */
  unknown: string[];
  /** Platforms asked for that no prompt of the brand is tracked on. */
  untracked: string[];
  /** Prompts tracked in none of the countries asked for. */
  elsewhere: string[];
  /** Countries asked for that none of these prompts is tracked in. */
  noCountry: string[];
  choice: SimulationChoice;
}

/**
 * The platforms: those asked for, else the last ones picked, else the usual
 * first ones. The countries: those asked for, else each prompt's main one.
 */
export function askedStart(
  setup: SimulationSetup,
  promptIds: readonly string[],
  platforms?: readonly string[],
  countries?: readonly string[],
): AskedStart {
  const ids = [...new Set(promptIds)];
  const asked = [...new Set(countries?.map((code) => code.trim().toUpperCase()))];
  const kept = (setup.chosen?.platforms ?? []).filter((id) => setup.platforms.includes(id));
  const wanted = platforms?.length
    ? [...new Set(platforms)]
    : kept.length
      ? kept
      : defaultPlatforms(setup.platforms);
  const byId = new Map<string, SimulationPrompt[]>();
  for (const p of setup.prompts) byId.set(p.promptId, [...(byId.get(p.promptId) ?? []), p]);
  const isAsked = (p: SimulationPrompt) => (asked.length ? asked.includes(p.region) : p.main);
  const known = ids.filter((id) => byId.has(id));
  const prompts = known.flatMap((id) => byId.get(id)!.filter(isAsked));
  return {
    prompts,
    unknown: ids.filter((id) => !byId.has(id)),
    untracked: wanted.filter((id) => !setup.platforms.includes(id)),
    elsewhere: known.filter((id) => !byId.get(id)!.some(isAsked)),
    noCountry: asked.filter((code) => !prompts.some((p) => p.region === code)),
    choice: {
      prompts: prompts.map((p) => p.id),
      platforms: orderPlatforms(wanted),
      customers: CUSTOMERS,
      personasOff: setup.chosen?.personasOff ?? [],
    },
  };
}

/** The countries a prompt is tracked in. */
export const trackedIn = (setup: SimulationSetup, promptId: string): string[] =>
  setup.prompts.flatMap((p) => (p.promptId === promptId && p.region ? [p.region] : []));
