/**
 * What a simulation is run for: one tracked prompt in one country, as
 * `promptId@TR`. The country is the location code tracking keeps with an
 * answer, '' for a prompt tracked in none. The API has the same rules in
 * server/src/lib/simulation/unit.js.
 */

export const unitId = (promptId: string, region: string) => `${promptId}@${region}`;

/** A deleted prompt's has its words in the id's place: they may hold an @ too. */
export function readUnit(id: string): { promptId: string; region: string } {
  const at = id.lastIndexOf('@');
  return { promptId: id.slice(0, at), region: id.slice(at + 1) };
}

/** The countries a prompt can be simulated in; one without any still has one. */
export const regionsOf = (regions: readonly string[] | null | undefined): string[] =>
  regions?.length ? [...new Set(regions)] : [''];

const countryOf = (region: string) => region.split(/[-~]/)[0];

/** Whether it is the brand's own country, or a part of it. */
export const isHome = (region: string, own: string | null | undefined) =>
  Boolean(own) && Boolean(region) && countryOf(region) === countryOf(own!);

/** The one taken without asking: the brand's own country, else the first. */
export const mainRegion = (regions: readonly string[], own: string | null | undefined): string =>
  regions.find((r) => r === own) ?? regions.find((r) => isHome(r, own)) ?? regions[0];

/** The countries of a list, the one with the most first. */
export function countriesOf(rows: readonly { region: string }[]): string[] {
  const count = new Map<string, number>();
  for (const { region } of rows) count.set(region, (count.get(region) ?? 0) + 1);
  return [...count.keys()].sort((a, b) => count.get(b)! - count.get(a)! || a.localeCompare(b));
}

/** How many prompts these are, whatever the number of countries. */
export const countPrompts = (ids: Iterable<string>) =>
  new Set([...ids].map((id) => readUnit(id).promptId)).size;
