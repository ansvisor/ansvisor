/**
 * The competitors setup suggests (POST /api/competitors/suggest), each once.
 *
 * The research asks for two groups, the global leaders of the brand's main
 * category and its local rivals in its market (Lacoste setup, 1 Dec 2026:
 * good local picks, but not Ralph Lauren), and a company can fit both, or
 * come back with its global and its local site. Two suggestions are the
 * same company when their names match (case, accents and punctuation
 * aside) or their domains do (www. aside); the first is kept. The brand
 * itself is left out too, by its name or its site.
 */

/** A domain as typed or returned: no scheme, path, www. or trailing dot, lowercase. */
function hostKey(domain) {
  return String(domain ?? '')
    .trim()
    .toLowerCase()
    .replace(/^[a-z][a-z0-9+.-]*:\/\//, '')
    .replace(/[/?#].*$/, '')
    .replace(/^www\./, '')
    .replace(/\.$/, '');
}

/** A name without case, accents, spaces or punctuation: "U.S. Polo Assn." → "uspoloassn". */
function nameKey(name) {
  return String(name ?? '')
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, '');
}

/**
 * The suggestions in their order, each company once and never the brand
 * itself. A suggestion without a name is dropped.
 *
 * @param {{ name: string, domain: string }[]} competitors
 * @param {{ brandName?: string, website?: string | null }} [brand]
 */
export function uniqueCompetitors(competitors, { brandName, website } = {}) {
  const ownName = nameKey(brandName);
  const ownHost = hostKey(website);
  const names = new Set();
  const hosts = new Set();
  const kept = [];
  for (const competitor of competitors ?? []) {
    const name = nameKey(competitor?.name);
    const host = hostKey(competitor?.domain);
    if (!name) continue;
    if (name === ownName || (host && host === ownHost)) continue;
    if (names.has(name) || (host && hosts.has(host))) continue;
    names.add(name);
    if (host) hosts.add(host);
    kept.push(competitor);
  }
  return kept;
}
