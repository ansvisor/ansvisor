/**
 * The platforms and API models a person picked for new prompts, before
 * tracking starts (owner, 2026-12-23). The writes still keep only what the
 * plan allows (filterByPlan).
 */
export interface PickedPromptEngines {
  platforms: string[];
  models?: string[];
}

/** A pick from the client, kept to strings; undefined when it names nothing. */
export function cleanPickedEngines(
  value: unknown,
): { platforms: string[]; models: string[] } | undefined {
  if (!value || typeof value !== 'object') return undefined;
  const { platforms, models } = value as { platforms?: unknown; models?: unknown };
  const strings = (list: unknown) =>
    Array.isArray(list) ? list.filter((x): x is string => typeof x === 'string' && x !== '') : [];
  const picked = { platforms: strings(platforms), models: strings(models) };
  return picked.platforms.length + picked.models.length > 0 ? picked : undefined;
}
