/**
 * Whether an answer that names the brand likely means something else with the
 * same name (#3533): another company, a person or a place. Fixed rules over
 * what the answer already carries, its entities (prompt_results.answer_entities,
 * 00653), its citations and its text: no model call and no request.
 *
 * A wrong flag costs more than a missed one, so every doubt means no flag:
 *
 *   - no entity with the brand's name, or a brand with no saved domain;
 *   - the entity's site is the brand's, or the answer cites or names one;
 *   - the site only says the name again ("acme.de", "acme-shop.com",
 *     "acme.shopify.com"), or doesn't say it at all ("holding.example",
 *     "wikipedia.org"): a country site, a parent company or a directory.
 *
 * What is left is flagged: a site that adds a word of its own to the name
 * ("acmeplumbing.com"), a town or a country, or a person when the name is
 * one word (a longer one may be the brand's founder's).
 *
 * The flag never changes a mention, a score or a sentiment.
 */
import { ownBrandNames, ownNameSearchMatcher, withoutBracketNote } from './brand-aliases.js';
import { extractHostname, ownDomainMatcher } from './response-parser.js';

const PERSON_TYPES = new Set(['person', 'people', 'human']);

/**
 * Types that can only be geography. "Place", "location" and "landmark" are
 * left out: a shop, a hotel or a restaurant is typed so too.
 */
const PLACE_TYPES = new Set([
  'city',
  'town',
  'village',
  'municipality',
  'county',
  'district',
  'neighborhood',
  'neighbourhood',
  'province',
  'country',
  'continent',
  'island',
  'river',
  'lake',
  'mountain',
  'geographic location',
  'geographical location',
]);

/** Below this many letters a name sits inside too many other words ("ace" in "facebook"). */
const MIN_NAME_CHARS = 4;

/**
 * Words a company adds to its own name for a site of its own. Anything of up
 * to three letters (a country, "app", "hq", "inc") counts as one too.
 */
const OWN_SITE_WORDS = [
  'academy',
  'africa',
  'america',
  'americas',
  'apps',
  'asia',
  'australia',
  'blog',
  'brand',
  'brands',
  'brasil',
  'brazil',
  'business',
  'canada',
  'careers',
  'charity',
  'cloud',
  'club',
  'community',
  'company',
  'corp',
  'corporate',
  'deutschland',
  'digital',
  'direct',
  'docs',
  'espana',
  'europe',
  'events',
  'foundation',
  'france',
  'germany',
  'global',
  'group',
  'help',
  'holding',
  'holdings',
  'home',
  'india',
  'international',
  'investors',
  'italia',
  'italy',
  'japan',
  'jobs',
  'labs',
  'life',
  'live',
  'media',
  'mexico',
  'news',
  'official',
  'online',
  'outlet',
  'partners',
  'polska',
  'press',
  'pro',
  'shop',
  'spain',
  'status',
  'store',
  'stores',
  'studio',
  'studios',
  'support',
  'team',
  'tech',
  'technologies',
  'technology',
  'turkey',
  'turkiye',
  'web',
  'website',
  'world',
  'worldwide',
];
const OWN_SITE_REST = new RegExp(`^(?:the|get|try|use|my|go)?(?:${OWN_SITE_WORDS.join('|')})*$`);

/** A name or a host label as its bare letters and digits: "Blue Bottle" → "bluebottle". */
function compact(text) {
  return String(text ?? '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\u0131/g, 'i')
    .replace(/[^\p{L}\p{N}]/gu, '');
}

const isOneWord = (name) => !/[\s&-]/.test(withoutBracketNote(name));

const typeWords = (type) =>
  String(type ?? '')
    .toLowerCase()
    .replace(/[_\s-]+/g, ' ')
    .trim();

/**
 * How a site that isn't the brand's own relates to its name: 'other' when a
 * label holds the name and a word that isn't a company's usual addition,
 * 'same' when it only says the name, 'unnamed' when it doesn't say it.
 */
function siteOf(host, names) {
  const labels = host.split('.').slice(0, -1).map(compact);
  let verdict = 'unnamed';
  for (const name of names) {
    if (name.length < MIN_NAME_CHARS) continue;
    for (const label of labels) {
      if (!label.startsWith(name) && !label.endsWith(name)) continue;
      const rest = label.startsWith(name) ? label.slice(name.length) : label.slice(0, -name.length);
      if (rest.length <= 3 || OWN_SITE_REST.test(rest)) return 'same';
      verdict = 'other';
    }
  }
  return verdict;
}

/**
 * @param {object} args
 * @param {Array<{ name: string, type?: string | null, website_url?: string | null }> | null | undefined} args.entities
 * @param {Array<{ url?: string }> | null | undefined} args.citations
 * @param {string} args.text The answer's text.
 * @param {number} args.mentionCount How often it names the brand.
 * @param {{ brandName: string, domains?: string[], aliases?: string[] }} args.brand
 * @returns {{ reason: 'site' | 'person' | 'place', host: string | null } | null}
 *   Why the answer likely means another entity, or null.
 */
export function nameConfusion({ entities, citations, text, mentionCount, brand }) {
  if (!(mentionCount > 0) || !Array.isArray(entities)) return null;
  const ownHosts = (brand?.domains ?? []).map((d) => extractHostname(d)).filter(Boolean);
  if (ownHosts.length === 0) return null;

  const isBrandName = ownNameSearchMatcher({ brandName: brand.brandName, aliases: brand.aliases });
  const named = entities.filter((e) => typeof e?.name === 'string' && isBrandName(e.name));
  if (named.length === 0) return null;

  // The answer knows the brand's own site: it means the brand, whatever else it says.
  const isOwn = ownDomainMatcher(ownHosts);
  const answer = String(text ?? '').toLowerCase();
  if (named.some((e) => isOwn(e.website_url))) return null;
  if ((citations ?? []).some((c) => isOwn(c?.url))) return null;
  if (ownHosts.some((host) => answer.includes(host))) return null;

  const names = [...new Set(ownBrandNames(brand).map(compact))].filter(Boolean);
  let found = null;
  for (const entity of named) {
    const host = extractHostname(entity.website_url);
    const site = host ? siteOf(host, names) : 'none';
    // One entry that may well be the brand clears the answer.
    if (site === 'same') return null;
    const type = typeWords(entity.type);
    if (site === 'other') found ??= { reason: 'site', host };
    else if (PLACE_TYPES.has(type)) found ??= { reason: 'place', host: null };
    else if (PERSON_TYPES.has(type) && isOneWord(entity.name))
      found ??= { reason: 'person', host: null };
    else return null;
  }
  return found;
}
