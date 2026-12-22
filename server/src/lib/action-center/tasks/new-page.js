/**
 * Where a new page goes (AC maturity plan, PR 2): when an action's work is a
 * page the brand doesn't have yet, its tasks name a suggested address and
 * say why the page is new, instead of "write a new page".
 *
 *  - The folder is the site's own first: the folder its pages of that kind
 *    already live in (/blog, /rehber, /resources…), read from its page
 *    inventory (site_pages). Without one, the folder follows the kind of site
 *    and the page to write: an app's help pages, a B2B site's resources, a
 *    glossary for a definition, a comparison folder for a comparison, guides
 *    otherwise. Without a kind of site, the play alone decides: the neutral
 *    choice.
 *  - The page's name is the topic's (or its first prompt's), as an address
 *    writes it: lower case, accents off, words joined by "-". A name with no
 *    Latin letters to write (Japanese, Arabic…) gets no address: the reason
 *    still says why the page is new.
 *  - The reason names the closest page the site has, when one shares the
 *    topic's words (page-matching.js), so the reader can check it first.
 *
 * Pure: the caller reads the pages (work-context.js).
 */

import { candidatePages, fold } from '../../page-matching.js';

/** The kinds of site a page's folder can follow (brands.site_type; playbooks). */
export const NEW_PAGE_SITE_TYPES = Object.freeze(['ecommerce', 'b2b', 'b2c', 'app']);

/**
 * A folder kind's names, in the languages the app writes, as sites name them
 * in their addresses: the site's own folder is found among these.
 */
const FOLDER_NAMES = Object.freeze({
  guides: [
    'guides',
    'guide',
    'rehber',
    'rehberler',
    'ratgeber',
    'guias',
    'guia',
    'gidsen',
    'gids',
    'poradniki',
    'poradnik',
    'blog',
    'articles',
    'learn',
    'makaleler',
    'yazilar',
  ],
  compare: [
    'compare',
    'comparison',
    'comparisons',
    'vs',
    'karsilastirma',
    'vergleich',
    'comparatif',
  ],
  glossary: ['glossary', 'sozluk', 'glossar', 'glossaire', 'glosario', 'glossario', 'woordenlijst'],
  help: ['help', 'support', 'yardim', 'hilfe', 'aide', 'ayuda', 'aiuto', 'ajuda', 'pomoc', 'docs'],
  resources: ['resources', 'kaynaklar', 'ressourcen', 'ressources', 'recursos', 'risorse', 'blog'],
});

/**
 * Whether an action's work writes a new page, so its tasks suggest an
 * address: the planner took its create branch (`contentExists: false`), or
 * one of its assets is to be created.
 */
export function writesNewPage(payload = {}) {
  return (
    payload.contentExists === false ||
    (Array.isArray(payload.assets) && payload.assets.some((asset) => asset?.decision === 'create'))
  );
}

/** The folder kind for a page to write, on a kind of site (null: neutral). */
export function folderKind(siteType, assetType) {
  if (assetType === 'comparison') return 'compare';
  if (assetType === 'definition') return siteType === 'app' ? 'help' : 'glossary';
  if (siteType === 'app') return 'help';
  if (siteType === 'b2b') return 'resources';
  return 'guides';
}

/** "Düz taban koşu ayakkabısı" → "duz-taban-kosu-ayakkabisi"; "" with nothing Latin to write. */
export function slugOf(text) {
  return fold(text)
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60)
    .replace(/-+$/, '');
}

const pathOf = (url) => {
  try {
    return new URL(url).pathname.replace(/\/+$/, '') || '/';
  } catch {
    return null;
  }
};

/** The first folder of each page's address that names a kind, the most used first. */
function siteFolder(pages, kind) {
  const names = new Set(FOLDER_NAMES[kind]);
  const counts = new Map();
  for (const page of pages) {
    const first = (pathOf(page.url) ?? '').split('/')[1];
    if (!first) continue;
    const name = fold(decodeURIComponent(first));
    if (names.has(name)) counts.set(first, (counts.get(first) ?? 0) + 1);
  }
  const [best] = [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  return best?.[0] ?? null;
}

/**
 * The new page's suggested address and the closest page the site has.
 *
 * @param {{ siteType?: string|null, assetType?: string|null, topic?: string|null,
 *   prompts?: string[], pages?: {url: string, title?: string|null, h1?: string|null,
 *   description?: string|null}[], folders: Record<string, string> }} input
 *   `folders`: each folder kind's default name in the brand's language
 *   (concrete-copy `path.*`)
 * @returns {{ path: string|null, folder: string|null, fromSite: boolean,
 *   closest: string|null } | null} null with no topic or prompt to name it by
 */
export function suggestNewPage({
  siteType = null,
  assetType = null,
  topic = null,
  prompts = [],
  pages = [],
  folders,
}) {
  const name = topic || prompts[0];
  if (!name) return null;
  const type = NEW_PAGE_SITE_TYPES.includes(siteType) ? siteType : null;
  const kind = folderKind(type, assetType);
  const own = siteFolder(pages, kind);
  const folder = own ?? folders[kind] ?? null;
  const slug = slugOf(name);
  let path = slug && folder ? `/${folder}/${slug}` : null;
  // An address the site already has isn't a new page's: no suggestion.
  if (path && pages.some((page) => pathOf(page.url) === path)) path = null;
  const [closest] = candidatePages([topic, ...prompts.slice(0, 5)].join(' '), pages, 1);
  return { path, folder, fromSite: !!own, closest: closest?.url ?? null };
}
