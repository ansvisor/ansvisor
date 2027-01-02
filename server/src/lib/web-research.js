import { generateText } from 'ai';
import { logger } from './logger.js';
import { resolveModel, webSearchTools } from './ai-provider.js';

/** A hung search must not hold the suggestion request open. */
const SEARCH_TIMEOUT_MS = 15_000;

/**
 * A quota or rate-limit wall on the grounded call. generateText already retried
 * a 429 twice before throwing, so by now the wall is not transient. Other
 * failures (auth, bad model, 5xx) are real and must reach the caller rather
 * than quietly turn into research without search.
 * @param {unknown} err
 */
export function isQuotaWall(err) {
  const e = err?.lastError ?? err;
  if (e?.statusCode === 429) return true;
  return /quota|rate.?limit|resource.?exhausted/i.test(String(e?.message ?? ''));
}

/**
 * One cheap plain-model call distills the research prompt into a short query,
 * the shape every SERP provider below wants.
 * @param {string} modelString - "provider/model"
 * @param {string} prompt
 * @returns {Promise<string>}
 */
async function distillQuery(modelString, prompt) {
  const { text: queryText } = await generateText({
    model: resolveModel(modelString),
    prompt: `Return ONE web search query (max 8 words, no quotes, no punctuation) to research this request:\n\n${prompt.slice(0, 500)}`,
  });
  return queryText
    .trim()
    .replace(/^["']+|["']+$/g, '')
    .split('\n')[0]
    .slice(0, 120);
}

/**
 * Where a search is made from: the install's own country, in English, for
 * suggestion research; a caller with a country and a language of its own
 * passes them. Providers without such an option search without it.
 *
 * @typedef {{ country?: string, language: string }} Place - ISO codes: 'TR', 'tr'.
 * @returns {Place}
 */
const installPlace = () => ({ country: process.env.WEB_RESEARCH_COUNTRY, language: 'en' });

/**
 * What a provider finds: [title, address, snippet] for each result.
 * @typedef {[string, string, string][]} Rows
 */

/**
 * Searches via Tavily when `TAVILY_API_KEY` is set. Provider search tools are
 * quota-gated on free keys — Google Search grounding 429s the whole suggestion
 * flow — so a SERP provider carries the search instead: the research call
 * distills the prompt into a short query once for the whole chain, the provider
 * fetches results, and a plain-model call synthesizes them (webResearch). Any
 * failure returns null so the caller falls back to the next provider or
 * no-search research.
 * @param {string} query - the search query, distilled once by webResearch()
 * @returns {Promise<Rows | null>}
 */
async function tavilyRows(query) {
  const key = process.env.TAVILY_API_KEY;
  if (!key) return null;
  try {
    if (!query) throw new Error('empty search query');
    const res = await fetch('https://api.tavily.com/search', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
      body: JSON.stringify({ query, max_results: 8, search_depth: 'basic' }),
      signal: AbortSignal.timeout(SEARCH_TIMEOUT_MS),
    });
    if (!res.ok) throw new Error(`Tavily search HTTP ${res.status}`);
    const data = await res.json();
    const results = Array.isArray(data?.results) ? data.results : [];
    if (!results.length) throw new Error('Tavily returned no results');
    return results.map((r) => [r.title, r.url, r.content || '']);
  } catch (err) {
    logger.warn({ err: err?.message }, 'tavily research failed; falling back');
    return null;
  }
}

/**
 * Research via Cloro's Google SERP endpoint when `CLORO_API_KEY` is set, a
 * natural second provider for installs that already hold a Cloro key for
 * tracking. Same shape as Tavily; the free tier is
 * credit-capped per month, so failures here must stay quiet and fall through
 * rather than surface.
 */
async function cloroRows(query, place) {
  const key = process.env.CLORO_API_KEY;
  if (!key) return null;
  try {
    if (!query) throw new Error('empty search query');
    const res = await fetch('https://api.cloro.dev/v1/monitor/google', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
      body: JSON.stringify({ query, country: place.country || 'US' }),
      signal: AbortSignal.timeout(SEARCH_TIMEOUT_MS),
    });
    if (!res.ok) throw new Error(`Cloro search HTTP ${res.status}`);
    const data = await res.json();
    const results = Array.isArray(data?.result?.organicResults) ? data.result.organicResults : [];
    if (!results.length) throw new Error('Cloro returned no results');
    return results.map((r) => [r.title, r.link, r.snippet || '']);
  } catch (err) {
    logger.warn({ err: err?.message }, 'cloro research failed; falling back');
    return null;
  }
}

/** Research through Context's query-relevant Highlights, only when explicitly configured. */
async function contextRows(query) {
  const key = process.env.CONTEXT_DEV_API_KEY;
  if (!key) return null;
  try {
    if (!query) throw new Error('empty search query');
    const res = await fetch('https://api.context.dev/v1/web/search', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
      body: JSON.stringify({ query, numResults: 8, highlightsOptions: { enabled: true } }),
      signal: AbortSignal.timeout(SEARCH_TIMEOUT_MS),
      redirect: 'error',
    });
    if (!res.ok) throw new Error(`Context search HTTP ${res.status}`);
    const data = await res.json();
    if ((data?.partial !== undefined && data.partial !== false) || !Array.isArray(data?.results)) {
      throw new Error('Context search did not return complete results');
    }
    const rows = data.results
      .flatMap((r) => {
        if (
          typeof r?.url !== 'string' ||
          !URL.canParse(r.url) ||
          typeof r.title !== 'string' ||
          r.highlights?.code !== 'SUCCESS' ||
          !Array.isArray(r.highlights.highlights)
        ) {
          return [];
        }
        const url = new URL(r.url);
        if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) return [];
        const content = r.highlights.highlights
          .filter((text) => typeof text === 'string' && text.trim())
          .join('\n');
        return content ? [[r.title, r.url, content]] : [];
      })
      .slice(0, 8);
    if (!rows.length) throw new Error('Context returned no usable Highlights');
    return rows;
  } catch {
    logger.warn('context research failed; falling back');
    return null;
  }
}

/**
 * Research via Scrape.do's Google SERP plugin when `SCRAPEDO_API_KEY` is set.
 * The free tier bills 10 credits per search out of 1,000 a month, so it is
 * best kept late in the chain. Any failure returns null so the caller falls
 * through.
 */
async function scrapedoRows(query, place) {
  const key = process.env.SCRAPEDO_API_KEY;
  if (!key) return null;
  try {
    if (!query) throw new Error('empty search query');
    const url =
      `https://api.scrape.do/plugin/google/search?token=${encodeURIComponent(key)}` +
      `&q=${encodeURIComponent(query)}&resolveGoto=true&hl=${encodeURIComponent(place.language)}` +
      `&gl=${encodeURIComponent((place.country || 'US').toLowerCase())}`;
    const res = await fetch(url, { signal: AbortSignal.timeout(SEARCH_TIMEOUT_MS) });
    if (!res.ok) throw new Error(`Scrape.do search HTTP ${res.status}`);
    const data = await res.json();
    const results = Array.isArray(data?.organic_results) ? data.organic_results : [];
    if (!results.length) throw new Error('Scrape.do returned no results');
    const top = results.slice(0, 10);
    return top.map((r) => [r.title, r.link, r.snippet || '']);
  } catch (err) {
    logger.warn({ err: err?.message }, 'scrape.do research failed; falling back');
    return null;
  }
}

/**
 * Research via Firecrawl's search endpoint when `FIRECRAWL_API_KEY` is set,
 * for installs that already hold a Firecrawl key for Site Audit. Same
 * shape as Tavily; any failure returns null so the
 * caller falls through.
 */
async function firecrawlRows(query) {
  const key = process.env.FIRECRAWL_API_KEY;
  if (!key) return null;
  try {
    if (!query) throw new Error('empty search query');
    const res = await fetch('https://api.firecrawl.dev/v2/search', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
      body: JSON.stringify({ query, limit: 8, origin: 'ansvisor' }),
      signal: AbortSignal.timeout(SEARCH_TIMEOUT_MS),
    });
    if (!res.ok) throw new Error(`Firecrawl search HTTP ${res.status}`);
    const data = await res.json();
    const results = Array.isArray(data?.data?.web) ? data.data.web : [];
    if (!results.length) throw new Error('Firecrawl returned no results');
    return results.map((r) => [r.title, r.url, r.description || '']);
  } catch (err) {
    logger.warn({ err: err?.message }, 'firecrawl research failed; falling back');
    return null;
  }
}

/**
 * Research via Keenable's search API, only when `WEB_RESEARCH_PROVIDERS` names
 * `keenable`. Keenable answers without a key on its public endpoint (rate
 * limited per IP, no charge), so a self-host install can get searched
 * suggestions without signing up for anything; with `KEENABLE_API_KEY` set the
 * keyed endpoint is used instead. Cards (answers Keenable writes itself at
 * short-lived cards.keenable.ai URLs) are turned off so every source is a page
 * that can be cited. Same shape as Tavily; any
 * failure returns null so the caller falls through.
 */
async function keenableRows(query) {
  const key = process.env.KEENABLE_API_KEY;
  try {
    if (!query) throw new Error('empty search query');
    const headers = { 'Content-Type': 'application/json', 'X-Keenable-Title': 'Ansvisor' };
    if (key) headers['X-API-Key'] = key;
    const res = await fetch(
      key ? 'https://api.keenable.ai/v1/search' : 'https://api.keenable.ai/v1/search/public',
      {
        method: 'POST',
        headers,
        body: JSON.stringify({
          query,
          max_results: 8,
          snippet_max_length: 1000,
          disable_cards: true,
        }),
        signal: AbortSignal.timeout(SEARCH_TIMEOUT_MS),
        redirect: 'error',
      },
    );
    if (!res.ok) throw new Error(`Keenable search HTTP ${res.status}`);
    const data = await res.json();
    const results = (Array.isArray(data?.results) ? data.results : []).filter(
      (r) => typeof r?.url === 'string' && URL.canParse(r.url),
    );
    if (!results.length) throw new Error('Keenable returned no results');
    return results.map((r) => [
      typeof r.title === 'string' ? r.title : '',
      r.url,
      typeof r.snippet === 'string' ? r.snippet : '',
    ]);
  } catch (err) {
    logger.warn({ err: err?.message }, 'keenable research failed; falling back');
    return null;
  }
}

/**
 * Research via SpecStream's web search API when `SPECSTREAM_API_KEY` is set,
 * only when `WEB_RESEARCH_PROVIDERS` names `specstream`. Uses the fast tier
 * (`speed=fast`). Results sit under `data.sources`; a row's text is its
 * snippet, or its highlights when the snippet is empty. A failed call's
 * `error.message` is kept in the log. Same distill-search-synthesize shape as
 * Tavily; any failure returns null so the caller falls through.
 */
async function specstreamRows(query) {
  const key = process.env.SPECSTREAM_API_KEY;
  if (!key) return null;
  try {
    if (!query) throw new Error('empty search query');
    const params = new URLSearchParams({ q: query, num: '8', speed: 'fast' });
    const res = await fetch(`https://api.specstream.ai/v1/web-search?${params}`, {
      headers: { Authorization: `Bearer ${key}` },
      signal: AbortSignal.timeout(SEARCH_TIMEOUT_MS),
      redirect: 'error',
    });
    if (!res.ok) {
      let message = '';
      try {
        const body = await res.json();
        if (typeof body?.error?.message === 'string') message = body.error.message;
      } catch {
        // not JSON: the status alone says enough
      }
      throw new Error(`SpecStream search HTTP ${res.status}${message ? `: ${message}` : ''}`);
    }
    const data = await res.json();
    const rows = (Array.isArray(data?.data?.sources) ? data.data.sources : []).flatMap((r) => {
      if (typeof r?.url !== 'string' || !URL.canParse(r.url)) return [];
      const snippet =
        typeof r.snippet === 'string' && r.snippet.trim()
          ? r.snippet
          : (Array.isArray(r.highlights) ? r.highlights : [])
              .filter((text) => typeof text === 'string' && text.trim())
              .join(' ');
      return [[typeof r.title === 'string' ? r.title : '', r.url, snippet]];
    });
    if (!rows.length) throw new Error('SpecStream returned no results');
    return rows;
  } catch (err) {
    logger.warn({ err: err?.message }, 'specstream research failed; falling back');
    return null;
  }
}

/**
 * Research via TinySearch (TinyFish) when `TINYFISH_API_KEY` is set, only when
 * `WEB_RESEARCH_PROVIDERS` names `tinyfish`. One page of results, with no
 * count parameter, so rows are cut to 8 like the others. The country is
 * sent as `location`, and the language too, as for Scrape.do. A key with characters a header cannot hold is refused before the
 * request, since fetch would echo it in the error. Same shape
 * as Tavily; any failure returns null so the caller falls
 * through.
 */
async function tinyfishRows(query, place) {
  if (!process.env.TINYFISH_API_KEY) return null;
  const key = process.env.TINYFISH_API_KEY.trim();
  try {
    if (!key) throw new Error('TINYFISH_API_KEY is blank');
    if (!/^[!-~]+$/.test(key)) throw new Error('TINYFISH_API_KEY has invalid characters');
    if (!query) throw new Error('empty search query');
    const params = new URLSearchParams({ query });
    params.set('location', place.country?.trim().toUpperCase() || 'US');
    params.set('language', place.language);
    const res = await fetch(`https://api.search.tinyfish.ai/?${params}`, {
      headers: { 'X-API-Key': key, 'X-TF-Client-Name': 'Ansvisor' },
      signal: AbortSignal.timeout(SEARCH_TIMEOUT_MS),
      redirect: 'error',
    });
    if (!res.ok) {
      let message = '';
      try {
        const body = await res.json();
        if (typeof body?.error?.message === 'string') message = body.error.message.slice(0, 300);
      } catch {
        // not JSON: the status alone says enough
      }
      throw new Error(`TinyFish search HTTP ${res.status}${message ? `: ${message}` : ''}`);
    }
    const data = await res.json();
    const rows = (Array.isArray(data?.results) ? data.results : [])
      .flatMap((r) => {
        if (typeof r?.url !== 'string' || !URL.canParse(r.url)) return [];
        const url = new URL(r.url);
        if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) return [];
        return [
          [
            typeof r.title === 'string' ? r.title : '',
            r.url,
            typeof r.snippet === 'string' ? r.snippet : '',
          ],
        ];
      })
      .slice(0, 8);
    if (!rows.length) throw new Error('TinyFish returned no results');
    return rows;
  } catch (err) {
    logger.warn({ err: err?.message }, 'tinyfish research failed; falling back');
    return null;
  }
}

/**
 * Research via SearchApi's Google engine when `SEARCHAPI_API_KEY` is set, only
 * when `WEB_RESEARCH_PROVIDERS` names `searchapi`. One page of results, cut to
 * 8 rows like the others. The country is sent as `gl` and the
 * language as `hl`, as for Scrape.do. Some links are Google
 * redirects that hide the site, so those rows name it in the title. A key a
 * header cannot hold is refused before the request, since fetch would echo it
 * in the error. Same shape as Tavily; any failure
 * returns null so the caller falls through.
 */
async function searchapiRows(query, place) {
  if (!process.env.SEARCHAPI_API_KEY) return null;
  const key = process.env.SEARCHAPI_API_KEY.trim();
  try {
    if (!key) throw new Error('SEARCHAPI_API_KEY is blank');
    if (!/^[!-~]+$/.test(key)) throw new Error('SEARCHAPI_API_KEY has invalid characters');
    if (!query) throw new Error('empty search query');
    const params = new URLSearchParams({ engine: 'google', q: query });
    params.set('gl', place.country?.trim().toLowerCase() || 'us');
    params.set('hl', place.language);
    const res = await fetch(`https://www.searchapi.io/api/v1/search?${params}`, {
      headers: { Authorization: `Bearer ${key}` },
      signal: AbortSignal.timeout(SEARCH_TIMEOUT_MS),
      redirect: 'error',
    });
    if (!res.ok) throw new Error(`SearchApi search HTTP ${res.status}`);
    let data;
    try {
      data = await res.json();
    } catch (err) {
      // A JSON parse error quotes the body; a timeout keeps its own message.
      throw err instanceof SyntaxError ? new Error('SearchApi returned invalid JSON') : err;
    }
    // A search that matched nothing also arrives as `error` on a 200.
    if (data?.error && data.error !== "Google didn't return any results.") {
      throw new Error('SearchApi reported an error');
    }
    const rows = (Array.isArray(data?.organic_results) ? data.organic_results : [])
      .flatMap((r) => {
        if (typeof r?.link !== 'string' || !URL.canParse(r.link)) return [];
        const url = new URL(r.link);
        if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) return [];
        const title = typeof r.title === 'string' ? r.title : '';
        const site = typeof r.domain === 'string' ? r.domain.trim() : '';
        const redirect = url.pathname === '/goto' && /(^|\.)google\.com$/.test(url.hostname);
        return [
          [
            redirect && site ? `${title} (${site})`.trim() : title,
            r.link,
            typeof r.snippet === 'string' ? r.snippet : '',
          ],
        ];
      })
      .slice(0, 8);
    if (!rows.length) throw new Error('SearchApi returned no results');
    return rows;
  } catch (err) {
    logger.warn({ err: err?.message }, 'searchapi research failed; falling back');
    return null;
  }
}

/**
 * Research via Automatio's web search when `AUTOMATIO_API_KEY` is set, only
 * when `WEB_RESEARCH_PROVIDERS` names `automatio`. One page of results, cut to
 * 8 rows like the others; the API has no count parameter. The country and the
 * language are sent, as for Scrape.do. A failed call's `error` text is kept in
 * the log. A key a header cannot hold is refused before the request, since
 * fetch would echo it in the error. Same shape as Tavily; any failure returns
 * null so the caller falls through.
 */
async function automatioRows(query, place) {
  if (!process.env.AUTOMATIO_API_KEY) return null;
  const key = process.env.AUTOMATIO_API_KEY.trim();
  try {
    if (!key) throw new Error('AUTOMATIO_API_KEY is blank');
    if (!/^[!-~]+$/.test(key)) throw new Error('AUTOMATIO_API_KEY has invalid characters');
    if (!query) throw new Error('empty search query');
    const res = await fetch('https://automatio.ai/api/v1/tools/web_search', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
      body: JSON.stringify({
        query,
        country: place.country?.trim().toLowerCase() || 'us',
        language: place.language,
      }),
      signal: AbortSignal.timeout(SEARCH_TIMEOUT_MS),
      redirect: 'error',
    });
    if (!res.ok) {
      let message = '';
      try {
        const body = await res.json();
        if (typeof body?.error === 'string') message = body.error.slice(0, 300);
      } catch {
        // not JSON: the status alone says enough
      }
      throw new Error(`Automatio search HTTP ${res.status}${message ? `: ${message}` : ''}`);
    }
    let data;
    try {
      data = await res.json();
    } catch (err) {
      // A JSON parse error quotes the body; a timeout keeps its own message.
      throw err instanceof SyntaxError ? new Error('Automatio returned invalid JSON') : err;
    }
    const rows = (Array.isArray(data?.data?.results) ? data.data.results : [])
      .flatMap((r) => {
        if (typeof r?.url !== 'string' || !URL.canParse(r.url)) return [];
        const url = new URL(r.url);
        if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) return [];
        return [
          [
            typeof r.title === 'string' ? r.title : '',
            r.url,
            typeof r.description === 'string' ? r.description : '',
          ],
        ];
      })
      .slice(0, 8);
    if (!rows.length) throw new Error('Automatio returned no results');
    return rows;
  } catch (err) {
    logger.warn({ err: err?.message }, 'automatio research failed; falling back');
    return null;
  }
}

/**
 * A research call's text. A prompt the provider blocks comes back as empty
 * text, not as an error: it is a failed call, never research.
 */
function textOf(result) {
  if (!result.text?.trim()) throw new Error('the model returned no text');
  return result.text;
}

/**
 * The plain-model synthesis every SERP provider shares: turn the fetched
 * results into the research answer the caller asked for.
 */
async function synthesize(modelString, prompt, rows) {
  const context = rows
    .map(([title, link, snippet]) => `[${title}](${link})\n${snippet}`)
    .join('\n\n');
  const result = await generateText({
    model: resolveModel(modelString),
    prompt: `${prompt}\n\nUse these web research results:\n${context}`,
  });
  return { text: textOf(result), searched: true, sources: rows.length };
}

/**
 * The SERP providers that can carry the search, each behind its own key.
 * `keyless` providers also run without their key once they are named in
 * `WEB_RESEARCH_PROVIDERS`; the key only lifts their limits.
 */
const SERP_PROVIDERS = [
  { name: 'tavily', keyEnv: 'TAVILY_API_KEY', rows: tavilyRows },
  { name: 'cloro', keyEnv: 'CLORO_API_KEY', rows: cloroRows },
  { name: 'context', keyEnv: 'CONTEXT_DEV_API_KEY', rows: contextRows },
  { name: 'scrapedo', keyEnv: 'SCRAPEDO_API_KEY', rows: scrapedoRows },
  { name: 'firecrawl', keyEnv: 'FIRECRAWL_API_KEY', rows: firecrawlRows },
  { name: 'keenable', keyEnv: 'KEENABLE_API_KEY', keyless: true, rows: keenableRows },
  { name: 'specstream', keyEnv: 'SPECSTREAM_API_KEY', rows: specstreamRows },
  { name: 'tinyfish', keyEnv: 'TINYFISH_API_KEY', rows: tinyfishRows },
  { name: 'searchapi', keyEnv: 'SEARCHAPI_API_KEY', rows: searchapiRows },
  { name: 'automatio', keyEnv: 'AUTOMATIO_API_KEY', rows: automatioRows },
];

/**
 * The providers that will actually run, in order: `WEB_RESEARCH_PROVIDERS`
 * (comma-separated, default `tavily`) names them and their
 * order, so Cloro, Context, Scrape.do, Firecrawl, Keenable, SpecStream, TinyFish, SearchApi and Automatio are opt-in
 * (`WEB_RESEARCH_PROVIDERS=tavily,cloro,context,scrapedo,firecrawl,keenable,specstream,tinyfish,searchapi,automatio`): an install that
 * already holds one of those keys for tracking or Site Audit should not start
 * spending those credits on suggestion research it never signed up for.
 * Unknown names are ignored and a provider without its API key is skipped
 * (Keenable, which has a keyless endpoint, runs either way once named), so
 * an install that holds only a Tavily key behaves exactly as it did before
 * this chain existed.
 * @returns {Array<{ name: string, keyEnv: string, rows: (query: string, place: Place) => Promise<Rows | null> }>}
 */
export function serpProviderOrder() {
  const requested = (process.env.WEB_RESEARCH_PROVIDERS || 'tavily')
    .split(',')
    .map((name) => name.trim().toLowerCase())
    .filter(Boolean);
  const byName = new Map(SERP_PROVIDERS.map((provider) => [provider.name, provider]));
  return requested
    .map((name) => byName.get(name))
    .filter((p) => p && (p.keyless || process.env[p.keyEnv]));
}

/**
 * The results of one search as they are, with no model call, from the first
 * provider of the chain that finds any. Null when none does, or none is set up
 * (then serpProviderOrder() is empty). Never throws.
 *
 * Titles, addresses and snippets are other people's text: data, never
 * instructions. Only web addresses come back, each once.
 *
 * @param {string} query
 * @param {Place} place
 * @returns {Promise<{ title: string, url: string, snippet: string }[] | null>}
 */
export async function searchResults(query, place) {
  for (const provider of serpProviderOrder()) {
    const rows = await provider.rows(query, place);
    const found = new Map();
    for (const [title, url, snippet] of rows ?? []) {
      if (typeof url !== 'string' || !/^https?:\/\//i.test(url) || !URL.canParse(url)) continue;
      if (!found.has(url)) found.set(url, { title: title || '', url, snippet: snippet || '' });
    }
    if (found.size) return [...found.values()];
  }
  return null;
}

/**
 * The research phase of the suggestion routes: one generateText call, with web
 * search attached when available — the SERP providers in
 * `WEB_RESEARCH_PROVIDERS` order (Tavily by default; Cloro, Context, Scrape.do,
 * Firecrawl, Keenable, SpecStream, TinyFish, SearchApi and Automatio opt-in), then the provider's own tool. The search query is distilled once for the whole chain, not once per
 * provider, so a quota wall on that call cannot repeat itself down the line.
 * Returns the text plus how many sources the answer drew on, so callers can
 * log it — a research step that silently stops searching shows up as
 * `sources: 0` instead of as suggestions that are quietly worse.
 *
 * A quota failure on the provider's grounded call falls back to research from
 * the model's own knowledge: a suggestion flow that survives beats one that
 * 500s, and `searched: false` keeps the downgrade visible in the logs. So does
 * a grounded call that answers with no text; no text from that last call throws.
 *
 * @param {string} modelString - "provider/model"
 * @returns {Promise<{ text: string, searched: boolean, sources: number }>}
 */
export async function webResearch(modelString, prompt) {
  const providers = serpProviderOrder();
  let query = '';
  if (providers.length) {
    try {
      query = await distillQuery(modelString, prompt);
    } catch (err) {
      logger.warn({ err: err?.message }, 'query distillation failed; skipping the SERP chain');
    }
  }
  if (query) {
    for (const provider of providers) {
      const rows = await provider.rows(query, installPlace());
      if (!rows) continue;
      try {
        return await synthesize(modelString, prompt, rows);
      } catch (err) {
        logger.warn(
          { err: err?.message, provider: provider.name },
          'search results not summed up; falling back',
        );
      }
    }
  }

  const tools = webSearchTools(modelString);
  if (tools) {
    try {
      const result = await generateText({
        model: resolveModel(modelString),
        prompt,
        tools,
      });
      if (result.text?.trim()) {
        return { text: result.text, searched: true, sources: result.sources?.length ?? 0 };
      }
      logger.warn(
        { finishReason: result.finishReason },
        'provider search-grounded research returned no text; falling back to no-search research',
      );
    } catch (err) {
      if (!isQuotaWall(err)) throw err;
      logger.warn(
        { err: err?.message },
        'provider search-grounded research failed; falling back to no-search research',
      );
    }
  }
  const result = await generateText({ model: resolveModel(modelString), prompt });
  return { text: textOf(result), searched: false, sources: 0 };
}
