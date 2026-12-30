/** A competitor on the brand-setup competitor step, suggested or typed in. */
export interface CompetitorChoice {
  name: string;
  domain: string;
  selected: boolean;
  /** It came from another tool's file (#3841) or another brand (#4239), not a suggestion. */
  fromFile?: boolean;
}

/** Same cleanup addCompetitor applies before saving. */
export function normalizeCompetitorDomain(raw: string): string {
  return raw
    .trim()
    .replace(/^https?:\/\//, '')
    .replace(/\/+$/, '');
}

function domainKey(domain: string): string {
  return domain.toLowerCase().replace(/^www\./, '');
}

/** Same domain, or same name when either side has no domain. */
function findChoice(
  list: readonly { name: string; domain: string }[],
  name: string,
  domain: string,
): number {
  return list.findIndex((c) =>
    domain && c.domain
      ? domainKey(c.domain) === domainKey(domain)
      : c.name.trim().toLowerCase() === name.toLowerCase(),
  );
}

/** Whether the list has the competitor already: its domain, or its name without one. */
export function hasCompetitor(
  list: readonly { name: string; domain: string }[],
  name: string,
  domain: string,
): boolean {
  return findChoice(list, name.trim(), normalizeCompetitorDomain(domain)) !== -1;
}

/**
 * Competitors from another tool's file, at the top of the list and ticked. A
 * suggestion the file names too is that one; the other suggestions stay in
 * the list, unticked: the person's own rivals are what they chose.
 */
export function bringCompetitors(
  list: CompetitorChoice[],
  brought: readonly { name: string; domain: string }[],
): CompetitorChoice[] {
  if (brought.length === 0) return list;
  const fromFile = brought.map((c) => ({ ...c, selected: true, fromFile: true }));
  const rest = list.filter((c) => !hasCompetitor(fromFile, c.name, c.domain));
  return [...fromFile, ...rest.map((c) => (c.fromFile ? c : { ...c, selected: false }))];
}

/**
 * Add a typed competitor to the top of the step's list, right under the field
 * it was typed into. One already listed — same domain, or same name when
 * either side has no domain — is selected instead of added twice, and
 * returned as `duplicate` so the caller can say so.
 */
export function addCompetitorChoice(
  list: CompetitorChoice[],
  rawName: string,
  rawDomain: string,
): { list: CompetitorChoice[]; duplicate: CompetitorChoice | null } {
  const name = rawName.trim();
  if (!name) return { list, duplicate: null };
  const domain = normalizeCompetitorDomain(rawDomain);

  const index = findChoice(list, name, domain);
  if (index !== -1) {
    const duplicate = list[index];
    return {
      list: list.map((c, i) => (i === index ? { ...c, selected: true } : c)),
      duplicate,
    };
  }
  return { list: [{ name, domain, selected: true }, ...list], duplicate: null };
}

/**
 * Fold freshly fetched suggestions into the list without dropping anything
 * already on it: the user can type competitors in while suggestions load,
 * and a retry must not wipe them. Suggestions already listed are skipped.
 * With competitors from another tool's file, they come unticked.
 */
export function mergeCompetitorSuggestions(
  list: CompetitorChoice[],
  suggestions: { name: string; domain: string }[],
): CompetitorChoice[] {
  const merged = [...list];
  const selected = !list.some((c) => c.fromFile);
  for (const s of suggestions) {
    const domain = normalizeCompetitorDomain(s.domain);
    if (findChoice(merged, s.name, domain) === -1) {
      merged.push({ name: s.name, domain, selected });
    }
  }
  return merged;
}
