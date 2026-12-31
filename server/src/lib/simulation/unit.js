/**
 * What a simulation is run for: one tracked prompt in one country. A prompt
 * tracked in two has two sets of AI answers, so two results, and each counts
 * once against the month's prompts.
 *
 * The country is the location code tracking keeps with an answer (`TR`,
 * `US-CA`), '' for a prompt tracked in none. The web has the same rules in
 * web/src/lib/simulation/unit.ts.
 */

export const unitId = (promptId, region) => `${promptId}@${region ?? ''}`;

/** A deleted prompt's has its words in the id's place: they may hold an @ too. */
export function readUnit(id) {
  const at = id.lastIndexOf('@');
  return { promptId: id.slice(0, at), region: id.slice(at + 1) };
}

/** The countries a prompt can be simulated in; one without any still has one. */
export const regionsOf = ({ regions }) => (regions?.length ? [...new Set(regions)] : ['']);

const countryOf = (region) => region.split(/[-~]/)[0];

/** Whether it is the brand's own country, or a part of it. */
export const isHome = (region, own) =>
  Boolean(own) && Boolean(region) && countryOf(region) === countryOf(own);

/** The one picked without asking: the brand's own country, else the first. */
export const mainRegion = (regions, own) =>
  regions.find((r) => r === own) ?? regions.find((r) => isHome(r, own)) ?? regions[0];

/**
 * The country to show beside a result: only where its prompt is tracked in
 * several, or its list has more than one.
 *
 * @param {Iterable<string>} listed - every region of the list
 */
export function shownRegions(listed) {
  const mixed = new Set(listed).size > 1;
  return (region, tracked) => (region && (mixed || (tracked?.length ?? 0) > 1) ? [region] : []);
}
