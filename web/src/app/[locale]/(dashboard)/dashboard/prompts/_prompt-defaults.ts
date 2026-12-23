import { isValidLocation, locationCode } from '@/lib/region';

/**
 * What a new prompt gets unless someone picks otherwise, as the brand's
 * Add Prompt card gave it: every engine the plan allows, and the brand's
 * location.
 */

export { useAllowedEngines } from '@/hooks/use-allowed-engines';

/** The brand's tracking location, as new prompts get it (addPromptToSet). */
export function brandLocation(region: string | undefined, state: string | undefined): string {
  const country = region ?? 'US';
  const candidate = locationCode(country, state ?? null);
  return isValidLocation(candidate) ? candidate : country;
}
