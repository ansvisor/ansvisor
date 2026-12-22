/**
 * What a third-party source action's signals say about its site (AC queue 4,
 * 12-10): the site, the role it plays (a publication, a community, a social
 * network, a review site or a reference work), how many AI answers to the
 * brand's prompts cite it and how many of those name the brand or only a
 * competitor, its pages those answers cite, and the prompts they answer.
 *
 * Read from what the nightly pass already stored: the source detector's
 * figures and the pages and prompts attached to them (signals/library/
 * detect.js attachSourcePages). Which competitor its answers name is read
 * as the action opens (work-context.js). No fetch and no model.
 */

/** The signals about a site AI answers cite (classifySource). */
export const SOURCE_KINDS = Object.freeze(
  new Set([
    'third_party_presence_gap',
    'competitor_cited_source',
    'competitor_winning_source',
    'third_party_citation_gap',
    'authority_citation_gap',
  ]),
);

/** Where a competitor is named and the brand never is. */
export const RIVAL_SOURCE_KINDS = Object.freeze(
  new Set(['competitor_cited_source', 'competitor_winning_source']),
);

/** The roles of sites a brand can earn a place on (signals/source-roles.js). */
const ROLES = new Set(['publication', 'community', 'social', 'review', 'reference']);

/** A site's pages and prompts a step names. */
const LISTED = 3;

const str = (value) => (typeof value === 'string' ? value.trim() : '');
const list = (value) => (Array.isArray(value) ? value : []);
const num = (value) =>
  value === null || value === undefined || value === '' || !Number.isFinite(Number(value))
    ? null
    : Number(value);
const bare = (value) =>
  str(value)
    .toLowerCase()
    .replace(/^https?:\/\//, '')
    .replace(/^www\./, '')
    .replace(/\/.*$/, '');

/**
 * `{ domain, role, kind, answers, withBrand, rivalOnly, pages, prompts,
 * others, total, rival }`, or null for an action with no source signal or not
 * about sources. `kind` is `absent` (no answer citing it names the brand),
 * `rival` (a competitor is named there and the brand isn't) or `rare` (the
 * brand is named in few of them); `pages` its cited pages, `{ url, answers }`;
 * `prompts` the prompts those answers answer, `{ id, text }`; `others` the
 * action's other sites and `total` how many it names; `rival` the competitor its answers name most, from
 * `work.sourceRival`.
 */
export function sourceFacts(payload = {}, signals = [], work = null) {
  const found = list(signals).filter((signal) => signal && SOURCE_KINDS.has(signal.kind));
  const entity = str(payload.targetEntity);
  if (found.length === 0 || (entity !== 'sources' && entity !== 'domains')) return null;

  const domains = [
    ...new Set(
      list(payload.targets)
        .map((target) => bare(target?.id) || bare(target?.label))
        .filter(Boolean),
    ),
  ];
  const domain = domains[0] ?? bare(found[0].payload?.domain);
  if (!domain) return null;
  const signal =
    found.find((s) => bare(s.payload?.domain) === domain) ??
    found.find((s) => list(s.payload?.targets).some((t) => bare(t?.id) === domain)) ??
    found[0];
  const p = signal.payload ?? {};

  const role = ROLES.has(str(p.role)) ? str(p.role) : null;
  let kind = 'rare';
  if (RIVAL_SOURCE_KINDS.has(signal.kind)) kind = 'rival';
  else if (signal.kind === 'third_party_presence_gap') kind = 'absent';

  const pages = list(p.exampleUrls)
    .filter((page) => /^https?:\/\//i.test(str(page?.url)))
    .slice(0, LISTED)
    .map((page) => ({ url: str(page.url), answers: num(page.answers) }));
  const prompts = [
    ...new Map(
      list(p.examplePrompts)
        .filter((prompt) => str(prompt?.text))
        .map((prompt) => [
          str(prompt.id) || str(prompt.text),
          { id: str(prompt.id) || null, text: str(prompt.text) },
        ]),
    ).values(),
  ];

  const rival = work?.sourceRival && str(work.sourceRival.name) ? work.sourceRival : null;
  return {
    domain,
    role,
    kind,
    answers: num(signal.current_value) ?? num(p.results),
    withBrand: num(signal.previous_value),
    rivalOnly: num(signal.change_value),
    pages,
    prompts,
    others: domains.slice(1),
    total: Math.max(domains.length, num(payload.targetCount) ?? 0, 1),
    rival: rival
      ? { name: str(rival.name), answers: num(rival.answers), read: num(rival.read) }
      : null,
  };
}
