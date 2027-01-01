import { createHash } from 'node:crypto';
import supabaseAdmin from '../../../config/supabase.js';
import { settlePool } from '../../concurrency.js';
import { currencyOfRegion } from '../../country-currencies.js';
import { logger } from '../../logger.js';
import { onSite } from '../answer-body.js';
import { ReaderStop } from '../reader-stop.js';
import { openAgentPages } from './open-pages.js';
import { AGENT_PAGE_VERSION, MOST_TASKS, readAgentPage } from './read-page.js';
import { makeSearches, writeSearches } from './searches.js';
import { AgentStop } from './stop.js';

/**
 * One research for each task: its searches, the pages they found, and what
 * those pages say. Everything the tries are made from (rules.js) is in what
 * comes back, so nothing is looked up again for an old result or a what-if.
 *
 * A page is opened once for all the tasks that found it, and what it says is
 * kept for the day (simulation_agent_pages, 00836). The own brand is found by
 * its domain: when no search has it, it wasn't found.
 */

/** Tasks researched together: they share their pages' readings. */
export const TOGETHER = MOST_TASKS;
/** Pages opened for one task, one a site. */
export const MOST_PAGES = 10;
const READ_AT_ONCE = 6;
/** Names a question's page is looked through for: the own brand's, and so many competitors'. */
const MOST_RIVALS = 20;
/** Failures in a row after which the provider is taken to be down. */
const GIVE_UP_AFTER = 5;
/** Keys in one read: they travel in the address. */
const CHUNK = 50;

const sha = (text) => createHash('sha256').update(text).digest('hex').slice(0, 40);
const keyOf = (brandId, url) => sha(`${brandId} ${url}`);
const askKey = (ask) => sha(JSON.stringify([AGENT_PAGE_VERSION, ask]));

/** A result's site without www, or null for a redirect that hides it. */
function siteOf(url) {
  const { hostname, pathname } = new URL(url);
  const host = hostname.toLowerCase().replace(/^www\./, '');
  const hides = /(^|\.)google\.[a-z.]+$/.test(host) && /^\/(goto|url)$/.test(pathname);
  return hides ? null : host;
}

/**
 * The companies the searches found, one page each: its highest. The own one
 * first, then those found highest and most often.
 */
function companiesIn(searches, { brand, competitors }) {
  const companies = new Map();
  searches.forEach(({ results }, s) => {
    (results ?? []).forEach(({ url, title }, i) => {
      const host = siteOf(url);
      if (!host) return;
      const own = onSite(host, brand.domains);
      const rival = own
        ? null
        : competitors.find((c) =>
            onSite(host, [c.domain, ...(c.aliasDomains ?? [])].filter(Boolean)),
          );
      const id = own ? brand.id : (rival?.id ?? host);
      const at = i + 1;
      const company = companies.get(id) ?? { id, own, rival, host, bySearch: {} };
      if (!company.url || at < Math.min(...Object.values(company.bySearch))) {
        Object.assign(company, { url, title, host });
      }
      company.bySearch[s] = Math.min(at, company.bySearch[s] ?? at);
      companies.set(id, company);
    });
  });
  const best = (c) => Math.min(...Object.values(c.bySearch));
  return [...companies.values()]
    .map(({ bySearch, ...c }) => ({ ...c, bySearch, places: Object.values(bySearch) }))
    .sort((a, b) => b.own - a.own || best(a) - best(b) || b.places.length - a.places.length)
    .slice(0, MOST_PAGES)
    .map(({ bySearch: _by, ...c }) => c);
}

/** What a task asks of a page (read-page.js). */
const askOf = ({ kind, text, place, country, wishes }, brands) => ({
  kind,
  text,
  ...(kind === 'choose' && {
    currency: currencyOfRegion(country) ?? null,
    ...(place && { place }),
    ...(wishes?.length && { wishes }),
  }),
  ...(kind === 'inform' && { brands }),
});

async function readKept(db, brandId, day, urls) {
  const keys = urls.map((url) => keyOf(brandId, url));
  const rows = [];
  for (let i = 0; i < keys.length; i += CHUNK) {
    const { data, error } = await db
      .from('simulation_agent_pages')
      .select('page_key, kind, facts, answers')
      .eq('brand_id', brandId)
      .eq('day', day)
      .in('page_key', keys.slice(i, i + CHUNK));
    // Only a saving: without it the pages are read again.
    if (error) logger.warn({ err: error, brandId }, 'simulation: kept agent pages not read');
    rows.push(...(data ?? []));
  }
  return new Map(rows.map((r) => [r.page_key, r]));
}

/**
 * What each page says for the tasks that found it, by address. Rejects with
 * AgentStop when the model doesn't answer, and as an own key's reader does.
 */
async function readPages({ brandId, day, wanted }, { db, open, read, onUsage }) {
  const urls = [...wanted.keys()];
  const kept = await readKept(db, brandId, day, urls);
  const known = new Map();
  const unread = [];
  for (const url of urls) {
    const had = kept.get(keyOf(brandId, url));
    const asks = [...wanted.get(url)].map(([key, ask]) => ({ key, ask }));
    const left = had ? asks.filter(({ key }) => !Object.hasOwn(had.answers, key)) : asks;
    known.set(url, {
      state: 'read',
      kind: had?.kind ?? null,
      company: had?.facts.company ?? '',
      answers: { ...had?.answers },
    });
    if (left.length) unread.push({ url, left });
  }

  const opened = await open(unread.map(({ url }) => url));
  let failures = 0;
  let halt = null;
  await settlePool(unread, READ_AT_ONCE, async ({ url, left }) => {
    const page = opened.get(url);
    const entry = known.get(url);
    if (page?.state !== 'read') {
      entry.state = page?.state ?? 'unread';
      return;
    }
    if (halt) return;
    try {
      const { reading, usage, modelId } = await read(
        page,
        left.map(({ ask }) => ask),
      );
      if (usage) onUsage?.(usage, modelId);
      if (!reading) throw new Error("the model's notes can't be used");
      failures = 0;
      entry.kind = reading.kind;
      entry.company = reading.company;
      left.forEach(({ key }, i) => (entry.answers[key] = reading.tasks[i]));
      const { error } = await db.from('simulation_agent_pages').upsert(
        {
          page_key: keyOf(brandId, url),
          day,
          brand_id: brandId,
          url,
          kind: entry.kind,
          facts: { company: entry.company },
          answers: entry.answers,
          read_at: new Date().toISOString(),
        },
        { onConflict: 'page_key,day' },
      );
      if (error) logger.warn({ err: error, brandId }, 'simulation: agent page not kept');
    } catch (err) {
      entry.state = 'unread';
      if (err instanceof ReaderStop) {
        halt = err;
        return;
      }
      failures += 1;
      logger.warn({ err, brandId }, 'simulation: agent page not looked through');
      if (failures >= GIVE_UP_AFTER) halt = new AgentStop('provider');
    }
  });
  if (halt) throw halt;
  // A few pages and not one looked through: a failure of ours, not pages without an offer.
  if (failures && ![...known.values()].some(({ state }) => state === 'read'))
    throw new AgentStop('provider');
  return known;
}

/** A source's kind as shown beside its name. */
const typeOf = ({ own, rival }, kind) => {
  if (own) return 'own';
  if (rival) return 'rival';
  return kind === 'offer' ? 'company' : (kind ?? 'other');
};

/**
 * The companies the tries choose from: those whose page offers something, for
 * a question those whose page says something, and always the own brand. A
 * page that couldn't be opened says nothing of what it is: it stays only for
 * the own brand and its competitors, as closed.
 */
function candidatesOf({ task, companies, pages, brand, competitors, brands }) {
  const key = askKey(askOf(task, brands));
  const candidates = companies.flatMap(({ rival, title: _title, ...company }) => {
    const page = pages.get(company.url);
    const said = page.state === 'read' ? page.answers[key] : null;
    const tracked = company.own || Boolean(rival);
    if (!said && !tracked) return [];
    if (said && !company.own && task.kind === 'choose' && page.kind !== 'offer') return [];
    return [
      {
        ...company,
        name: company.own ? brand.brandName : rival?.name || page.company || company.host,
        type: typeOf({ own: company.own, rival }, page.kind),
        page: page.kind,
        facts: said?.facts ?? {},
        quotes: said?.quotes ?? {},
        ...(!said && { closed: true, state: page.state === 'read' ? 'unread' : page.state }),
      },
    ];
  });
  const own = { id: brand.id, own: true, name: brand.brandName, type: 'own' };
  // Named on another's page without one of its own found: an answer can still write its name.
  const named = new Set(candidates.flatMap((c) => Object.keys(c.facts.brands ?? {})));
  const here = new Set(candidates.map((c) => c.id));
  const absent = (c) => ({ ...c, places: [], facts: {}, quotes: {} });
  return [
    ...(here.has(brand.id) ? [] : [absent(own)]),
    ...candidates,
    ...competitors
      .filter((c) => named.has(c.id) && !here.has(c.id))
      .map(({ id, name }) => absent({ id, name, type: 'rival' })),
  ];
}

/** Whether there is anything to choose, or to answer with. */
const usable = (kind) => (c) =>
  !c.closed &&
  c.places.length > 0 &&
  (kind === 'choose' ? c.page === 'offer' : c.facts.fits !== false);

/**
 * @typedef {object} AgentTask
 * @property {'choose' | 'inform'} kind
 * @property {string} text
 * @property {string} country - ISO code, '' for none.
 * @property {string} language
 * @property {{ budget?: number | null, days?: number | null }} [conditions]
 * @property {string} [place] - Where it must be served, in words.
 * @property {{ id: string, text: string }[]} [wishes]
 *
 * @param {object} input
 * @param {{ id: string, brandName: string, domains: string[] }} input.brand
 * @param {{ id: string, name: string, domain?: string, aliasDomains?: string[] }[]} input.competitors
 * @param {AgentTask[]} input.tasks - TOGETHER at most
 * @param {object} [deps]
 * @param {{ modelId?: string, call?: Function }} [deps.how] - whose model and key; ours without
 * @param {(usage: object, modelId: string) => void} [deps.onUsage]
 * @returns {Promise<{ found: boolean, reason: 'no_results' | 'no_offer' | 'no_answer' | null,
 *   research: object }[]>} in the tasks' order
 */
export async function researchTasks(
  { brand, competitors, tasks },
  {
    db = supabaseAdmin,
    how = {},
    write = writeSearches,
    search = makeSearches,
    open = openAgentPages,
    read = readAgentPage,
    onUsage,
    now = Date.now(),
  } = {},
) {
  const found = await settlePool(tasks, TOGETHER, async (task) => {
    const { conditions = {}, place, country, language, text } = task;
    const asked = [
      conditions.budget && `${conditions.budget} ${currencyOfRegion(country) ?? ''}`.trim(),
      place,
    ].filter(Boolean);
    const queries = await write(
      { text, conditions: asked.join(', '), country, language },
      { ...how, onUsage },
    );
    const searches = await search(queries, { country, language });
    return { searches, companies: companiesIn(searches, { brand, competitors }) };
  });
  for (const { reason } of found) if (reason) throw reason;
  const searched = found.map((f) => f.value);

  // The same for every question of the brand, in a fixed order: a reading is kept by what was asked.
  const brands = [
    { id: brand.id, names: [brand.brandName] },
    ...[...competitors]
      .sort((a, b) => (a.id < b.id ? -1 : 1))
      .slice(0, MOST_RIVALS)
      .map(({ id, name, aliases = [] }) => ({ id, names: [name, ...aliases] })),
  ];
  const wanted = new Map();
  searched.forEach(({ companies }, i) => {
    const ask = askOf(tasks[i], brands);
    for (const { url } of companies) {
      if (!wanted.has(url)) wanted.set(url, new Map());
      wanted.get(url).set(askKey(ask), ask);
    }
  });
  const pages = await readPages(
    { brandId: brand.id, day: new Date(now).toISOString().slice(0, 10), wanted },
    { db, open, read: (page, asks) => read(page, asks, how), onUsage },
  );

  return tasks.map((task, i) => {
    const { searches, companies } = searched[i];
    const candidates = candidatesOf({ task, companies, pages, brand, competitors, brands });
    const any = candidates.some(usable(task.kind));
    const none = task.kind === 'choose' ? 'no_offer' : 'no_answer';
    return {
      found: any,
      reason: any ? null : companies.length ? none : 'no_results',
      research: { searches, candidates },
    };
  });
}
