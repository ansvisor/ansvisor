/**
 * External-data audit signals (Faz 2). Currently just brand-entity: does the
 * brand have a Wikidata item, and are its facts complete and the same as the
 * page's (#3474)? AI engines use Wikidata to tell who a brand is.
 *
 * The item is matched by the brand's domain (its official website, P856),
 * never by name alone, so a famous namesake never passes. No LLM: Wikidata's
 * public API only, at most once a day per brand (the Wikidata part of an
 * earlier audit's evidence is reused, see cachedWikidata). Degrades to 'na'
 * on any failure, so it never sinks the audit.
 */

import supabaseAdmin from '../../config/supabase.js';
import { normHost, normStoredDomain, onBrandDomain } from './host.js';
import { organizationNodes } from './signals/structure.js';

const KEY = 'brand-entity';
const WIKIDATA_API = 'https://www.wikidata.org/w/api.php';
const USER_AGENT = 'AnsvisorSiteAudit/1.0 (+https://docs.ansvisor.com/guides/ansvisor-bot)';
const TIMEOUT_MS = 8000;

/** How long a brand's Wikidata lookup is reused. */
export const WIKIDATA_TTL_MS = 24 * 60 * 60 * 1000;
/** Search hits read per search; items named like the brand shown when none is it. */
export const WIKIDATA_LIMITS = { search: 10, namesakes: 3 };

/**
 * The social accounts compared: the Wikidata property that holds the account,
 * and how a sameAs URL on the page names it (its path's first match group).
 */
export const SOCIAL_ACCOUNTS = [
  { key: 'x', property: 'P2002', hosts: ['x.com', 'twitter.com'], path: /^\/@?(\w{1,15})\/?$/ },
  { key: 'instagram', property: 'P2003', hosts: ['instagram.com'], path: /^\/([\w.]{1,30})\/?$/ },
  { key: 'linkedin', property: 'P4264', hosts: ['linkedin.com'], path: /^\/company\/([^/]+)\/?$/ },
  { key: 'facebook', property: 'P2013', hosts: ['facebook.com'], path: /^\/([\w.-]+)\/?$/ },
  { key: 'youtube', property: 'P2397', hosts: ['youtube.com'], path: /^\/channel\/([\w-]+)\/?$/ },
  { key: 'tiktok', property: 'P7085', hosts: ['tiktok.com'], path: /^\/@([\w.]+)\/?$/ },
];

const PROPERTY = { website: 'P856', logo: 'P154', inception: 'P571', country: 'P17' };

/** One Wikidata API call; throws on a network error or a non-OK answer. */
async function wikidata(params, fetchImpl) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const res = await fetchImpl(
      `${WIKIDATA_API}?${new URLSearchParams({ ...params, format: 'json' })}`,
      { signal: controller.signal, headers: { 'user-agent': USER_AGENT } },
    );
    if (!res.ok) throw new Error(`wikidata ${res.status}`);
    const data = await res.json();
    if (data?.error) throw new Error(`wikidata ${data.error.code ?? 'error'}`);
    return data;
  } finally {
    clearTimeout(timer);
  }
}

/** A claim's values, best rank first, without the deprecated ones. */
function claimValues(entity, property) {
  const claims = (entity?.claims?.[property] ?? []).filter((c) => c.rank !== 'deprecated');
  const preferred = claims.filter((c) => c.rank === 'preferred');
  return (preferred.length > 0 ? preferred : claims)
    .map((c) => c.mainsnak?.datavalue?.value)
    .filter((v) => v !== undefined && v !== null);
}

/** A Wikidata time value's year ("+2014-00-00T00:00:00Z" → "2014"); null below year precision. */
function yearOf(value) {
  if (!value || typeof value.time !== 'string' || value.precision < 9) return null;
  const match = /^[+-]0*(\d{1,4})-/.exec(value.time);
  return match ? match[1] : null;
}

/** The wiki of a brand's language ("pt-BR" → "ptwiki"). */
function wikiOf(language) {
  const code = String(language || 'en')
    .split('-')[0]
    .toLowerCase();
  return /^[a-z]{2,3}$/.test(code) ? `${code}wiki` : 'enwiki';
}

/** An item's facts as the signal shows them. */
function itemFacts(entity, language) {
  const wiki = wikiOf(language);
  const accounts = {};
  for (const account of SOCIAL_ACCOUNTS) {
    const value = claimValues(entity, account.property).find((v) => typeof v === 'string');
    if (value) accounts[account.key] = value;
  }
  const country = claimValues(entity, PROPERTY.country).find((v) => v?.id);
  return {
    qid: entity.id,
    label: entity.labels?.en?.value ?? null,
    description: entity.descriptions?.en?.value ?? null,
    websites: claimValues(entity, PROPERTY.website).filter((v) => typeof v === 'string'),
    founded: claimValues(entity, PROPERTY.inception).map(yearOf).find(Boolean) ?? null,
    logo: claimValues(entity, PROPERTY.logo).length > 0,
    countryId: country?.id ?? null,
    accounts,
    wikipedia: {
      en: Boolean(entity.sitelinks?.enwiki),
      ...(wiki !== 'enwiki'
        ? { [wiki.replace(/wiki$/, '')]: Boolean(entity.sitelinks?.[wiki]) }
        : {}),
    },
  };
}

const onDomain = (website, domains) => {
  const host = normHost(website);
  return Boolean(host) && domains.some((d) => host === d || host.endsWith(`.${d}`));
};

/** The brand's domains, normalized, each once. */
export function brandDomains(rows) {
  return [...new Set((rows ?? []).map((d) => normStoredDomain(d?.domain ?? d)).filter(Boolean))];
}

/** What identifies a lookup: a cached one is reused only for the same brand facts. */
export const lookupKey = ({ name, domains, language }) =>
  [String(name).trim().toLowerCase(), [...domains].sort().join(','), wikiOf(language)].join('|');

/**
 * Look the brand up on Wikidata: search by its name (and by its domain's
 * first label, "acme" for acme.com, when that differs), read the hits, and
 * take the one whose official website is on the brand's domain. When none
 * is, an item with the brand's exact name and a website elsewhere may still
 * be it (`nameMatch`), and the other hits are namesakes. At most three
 * calls: the searches, the items, and the country's name.
 */
export async function lookupWikidata(
  { name, domains, language },
  { fetch: fetchImpl = fetch } = {},
) {
  const searches = [name];
  const root = (domains[0] ?? '').split('.')[0];
  if (root && root.length > 2 && root.toLowerCase() !== name.toLowerCase()) searches.push(root);
  const results = await Promise.all(
    searches.map((search) =>
      wikidata(
        {
          action: 'wbsearchentities',
          search,
          language: 'en',
          uselang: 'en',
          type: 'item',
          limit: String(WIKIDATA_LIMITS.search),
        },
        fetchImpl,
      ),
    ),
  );
  const ids = [...new Set(results.flatMap((r) => (r.search ?? []).map((h) => h.id)))].slice(0, 50);
  const base = { checkedAt: new Date().toISOString(), key: lookupKey({ name, domains, language }) };
  if (ids.length === 0) return { ...base, item: null, nameMatch: null, namesakes: [] };

  const wiki = wikiOf(language);
  const lang = wiki.replace(/wiki$/, '');
  const { entities = {} } = await wikidata(
    {
      action: 'wbgetentities',
      ids: ids.join('|'),
      props: 'labels|descriptions|claims|sitelinks',
      languages: [...new Set(['en', lang])].join('|'),
      sitefilter: [...new Set(['enwiki', wiki])].join('|'),
    },
    fetchImpl,
  );
  const items = ids.map((id) => entities[id]).filter((e) => e && !e.missing);
  const facts = items.map((e) => itemFacts(e, language));
  const item = facts.find((f) => f.websites.some((w) => onDomain(w, domains))) ?? null;
  const lower = name.trim().toLowerCase();
  const nameMatch = item
    ? null
    : (facts.find((f) => f.label?.toLowerCase() === lower && f.websites.length > 0) ?? null);
  const namesakes = item
    ? []
    : facts
        .filter((f) => f !== nameMatch && f.label?.toLowerCase().includes(lower))
        .slice(0, WIKIDATA_LIMITS.namesakes)
        .map(({ qid, label, description }) => ({ qid, label, description }));

  let country = null;
  if (item?.countryId) {
    const named = await wikidata(
      { action: 'wbgetentities', ids: item.countryId, props: 'labels', languages: 'en' },
      fetchImpl,
    ).catch(() => null);
    country = named?.entities?.[item.countryId]?.labels?.en?.value ?? null;
  }
  const short = (f) =>
    f && {
      ...f,
      websites: f.websites.slice(0, 3),
      ...(f === item ? { country } : {}),
    };
  return { ...base, item: short(item), nameMatch: short(nameMatch), namesakes };
}

/** An account's handle from a sameAs URL, or null for a URL that isn't one. */
function accountOf(url, account) {
  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    return null;
  }
  const host = parsed.hostname.replace(/^www\./i, '').toLowerCase();
  if (!account.hosts.some((h) => host === h || host.endsWith(`.${h}`))) return null;
  return account.path.exec(parsed.pathname)?.[1] ?? null;
}

/**
 * What the page's Organization markup says about the brand: its founding
 * year and the accounts its sameAs links to. Read only on the brand's own
 * pages; another site's Organization is not the brand.
 */
export function pageFacts(ctx, domains) {
  if (!ctx?.$ || !onBrandDomain(ctx.url, domains)) return null;
  const orgs = organizationNodes(ctx);
  if (orgs.length === 0) return null;
  const accounts = {};
  let founded = null;
  for (const node of orgs) {
    const year = /^\s*(\d{4})/.exec(String(node.foundingDate ?? ''))?.[1];
    founded ??= year ?? null;
    const links = (Array.isArray(node.sameAs) ? node.sameAs : [node.sameAs]).filter(
      (v) => typeof v === 'string',
    );
    for (const account of SOCIAL_ACCOUNTS) {
      if (accounts[account.key]) continue;
      const handle = links.map((l) => accountOf(l.trim(), account)).find(Boolean);
      if (handle) accounts[account.key] = handle;
    }
  }
  return { founded, accounts };
}

const same = (a, b) => String(a).toLowerCase() === String(b).toLowerCase();

/**
 * Each fact's row: Wikidata's value, the page's, and whether they agree
 * ('ok'), differ, or Wikidata lacks it ('missing'). A social account shows
 * when either side has it; a missing one counts only when the page has it.
 */
function factRows(item, page, domains) {
  const rows = [
    {
      key: 'website',
      wikidata: normHost(item.websites.find((w) => onDomain(w, domains))),
      status: 'ok',
    },
  ];
  const founded = { key: 'founded', wikidata: item.founded, page: page?.founded ?? null };
  founded.status = !item.founded
    ? 'missing'
    : founded.page && founded.page !== item.founded
      ? 'differs'
      : 'ok';
  rows.push(founded, {
    key: 'logo',
    wikidata: item.logo || null,
    status: item.logo ? 'ok' : 'missing',
  });
  for (const account of SOCIAL_ACCOUNTS) {
    const ours = item.accounts[account.key] ?? null;
    const theirs = page?.accounts?.[account.key] ?? null;
    if (!ours && !theirs) continue;
    rows.push({
      key: account.key,
      wikidata: ours,
      page: theirs,
      status: !ours ? 'missing' : theirs && !same(ours, theirs) ? 'differs' : 'ok',
    });
  }
  rows.push({
    key: 'country',
    wikidata: item.country ?? null,
    status: item.countryId ? 'ok' : 'missing',
  });
  return rows;
}

/**
 * The signal from a lookup and the page: pass when the brand's item has its
 * facts and they agree with the page; warn when facts are missing or
 * differ, or when only an item with the brand's name (and a website
 * elsewhere) was found; fail when there is none.
 */
export function brandEntityResult({ wikidata: found, page, domains, name }) {
  const shared = { name, domain: domains[0], checkedAt: found.checkedAt };
  if (found.item) {
    const facts = factRows(found.item, page, domains);
    const differs = facts.filter((f) => f.status === 'differs').length;
    const missing = facts.filter((f) => f.status === 'missing').length;
    const ok = differs === 0 && missing === 0;
    return {
      key: KEY,
      status: ok ? 'pass' : 'warn',
      score: ok ? 1 : 0.5,
      evidence: {
        ...shared,
        match: 'domain',
        qid: found.item.qid,
        label: found.item.label,
        description: found.item.description,
        facts,
        wikipedia: found.item.wikipedia,
        comparedWithPage: Boolean(page),
        differs,
        missing,
        wikidata: found,
      },
    };
  }
  if (found.nameMatch) {
    return {
      key: KEY,
      status: 'warn',
      score: 0.5,
      evidence: {
        ...shared,
        match: 'name',
        qid: found.nameMatch.qid,
        label: found.nameMatch.label,
        description: found.nameMatch.description,
        website: normHost(found.nameMatch.websites[0]),
        wikidata: found,
      },
    };
  }
  return {
    key: KEY,
    status: 'fail',
    score: 0,
    evidence: { ...shared, match: 'none', namesakes: found.namesakes, wikidata: found },
  };
}

/**
 * The brand's Wikidata lookup from an audit of the last day, when it was
 * made for the same name, domains and language: Wikidata is asked about a
 * brand at most once a day, however many of its pages are audited.
 */
export async function cachedWikidata(brandId, key, { now = Date.now() } = {}) {
  if (!brandId) return null;
  const since = new Date(now - WIKIDATA_TTL_MS).toISOString();
  const { data: audits, error } = await supabaseAdmin
    .from('site_audits')
    .select('id')
    .eq('brand_id', brandId)
    .eq('status', 'completed')
    .gte('created_at', since)
    .order('created_at', { ascending: false })
    .limit(20);
  if (error || !audits?.length) return null;
  const { data: rows } = await supabaseAdmin
    .from('audit_signal_results')
    .select('evidence')
    .eq('signal_key', KEY)
    .in(
      'audit_id',
      audits.map((a) => a.id),
    );
  return (
    (rows ?? [])
      .map((r) => r.evidence?.wikidata)
      .filter((w) => w?.key === key && Date.parse(w.checkedAt) >= now - WIKIDATA_TTL_MS)
      .sort((a, b) => Date.parse(b.checkedAt) - Date.parse(a.checkedAt))[0] ?? null
  );
}

/** Lookups in flight or made in the last day, by lookupKey: a bulk run asks once. */
const lookups = new Map();

function sharedLookup(input, key, options) {
  const hit = lookups.get(key);
  if (hit && Date.now() - hit.at < WIKIDATA_TTL_MS) return hit.promise;
  const promise = lookupWikidata(input, options);
  lookups.set(key, { at: Date.now(), promise });
  promise.catch(() => lookups.delete(key));
  return promise;
}

/** Forget the in-process lookups (tests). */
export function clearWikidataLookups() {
  lookups.clear();
}

/**
 * The brand-entity signal for one audited page. `domains`: the brand's
 * brand_domains rows (or plain domains); `language`: the brand's language,
 * whose Wikipedia article is looked for besides the English one.
 */
export async function evaluateBrandEntity(
  { brandId, name: brandName, domains: domainRows, language, ctx } = {},
  { fetch: fetchImpl = fetch, readCache = cachedWikidata } = {},
) {
  const name = (brandName || '').trim();
  if (!name) return { key: KEY, status: 'na', score: null, evidence: { reason: 'no brand name' } };
  const domains = brandDomains(domainRows);
  if (domains.length === 0) {
    return { key: KEY, status: 'na', score: null, evidence: { noDomain: true } };
  }
  const input = { name, domains, language };
  const key = lookupKey(input);
  try {
    const found =
      (await readCache(brandId, key).catch(() => null)) ??
      (await sharedLookup(input, key, { fetch: fetchImpl }));
    return brandEntityResult({ wikidata: found, page: pageFacts(ctx, domains), domains, name });
  } catch (err) {
    return { key: KEY, status: 'na', score: null, evidence: { error: err.message } };
  }
}
