import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import * as cheerio from 'cheerio';
import { beforeEach, describe, expect, it, vi } from 'vitest';

/** site_audits and audit_signal_results rows cachedWikidata reads. */
const db = { audits: [], results: [] };

vi.mock('../../config/supabase.js', () => {
  const query = (table) => {
    const filters = [];
    const q = {
      select: () => q,
      eq: (col, value) => (filters.push((r) => r[col] === value), q),
      gte: (col, value) => (filters.push((r) => r[col] >= value), q),
      in: (col, values) => (filters.push((r) => values.includes(r[col])), q),
      order: () => q,
      limit: () => q,
      then: (resolve) =>
        resolve({
          data: (table === 'site_audits' ? db.audits : db.results).filter((r) =>
            filters.every((f) => f(r)),
          ),
          error: null,
        }),
    };
    return q;
  };
  return { default: { from: query } };
});

const {
  brandEntityResult,
  cachedWikidata,
  clearWikidataLookups,
  evaluateBrandEntity,
  lookupKey,
  lookupWikidata,
  pageFacts,
} = await import('./external-signals.js');

/**
 * The brand-entity signal (#3474) against Wikidata answers recorded from its
 * live API for "Patagonia" (__fixtures__/wikidata-patagonia.json): the
 * clothing company is found by its website, never by its name, which is
 * first a region's, a genus's and a town's.
 */

const FIXTURE = JSON.parse(
  readFileSync(join(import.meta.dirname, '__fixtures__/wikidata-patagonia.json'), 'utf8'),
);
const COMPANY = 'Q1660552';

/** A fetch that answers from the recording (then `edit`); a search it has no answer for finds nothing. */
function recordedFetch({ edit = (body) => body, status = 200 } = {}) {
  const calls = [];
  const fn = vi.fn(async (url) => {
    const params = Object.fromEntries(new URL(url).searchParams);
    calls.push(params);
    // Matched on what is asked for, whatever the languages: one recording serves every brand language.
    const hit = FIXTURE.calls.find((c) =>
      ['action', 'search', 'ids'].every((k) => c.params[k] === params[k]),
    );
    const body = edit(
      hit
        ? JSON.parse(JSON.stringify(hit.body))
        : params.action === 'wbsearchentities'
          ? { search: [] }
          : { entities: {} },
      params,
    );
    return { ok: status === 200, status, json: async () => body };
  });
  fn.calls = calls;
  return fn;
}

/** The company's item with these claims changed. */
const withClaims = (claims) => (body) => {
  if (body.entities?.[COMPANY]) Object.assign(body.entities[COMPANY].claims, claims);
  return body;
};
const inception = (year, rank = 'normal') => ({
  P571: [
    {
      rank,
      mainsnak: {
        snaktype: 'value',
        property: 'P571',
        datavalue: { value: { time: `+${year}-00-00T00:00:00Z`, precision: 9 }, type: 'time' },
      },
    },
  ],
});

/** A brand page with an Organization's foundingDate and sameAs. */
const orgPage = (org, url = 'https://www.patagonia.com/home/') => ({
  url,
  $: cheerio.load(
    `<html><head><script type="application/ld+json">${JSON.stringify({
      '@context': 'https://schema.org',
      '@type': 'Organization',
      name: 'Patagonia',
      ...org,
    })}</script></head><body></body></html>`,
  ),
});

const BRAND = { brandId: 'b1', name: 'Patagonia', domains: [{ domain: 'patagonia.com' }] };
const noCache = async () => null;

beforeEach(() => {
  clearWikidataLookups();
  db.audits = [];
  db.results = [];
});

describe('lookupWikidata', () => {
  it('takes the item whose official website is on the brand domain, not the first namesake', async () => {
    const fetch = recordedFetch();
    const found = await lookupWikidata(
      { name: 'Patagonia', domains: ['patagonia.com'], language: 'tr' },
      { fetch },
    );
    expect(found.item).toMatchObject({
      qid: COMPANY,
      label: 'Patagonia, Inc.',
      logo: true,
      country: 'United States',
      accounts: { x: 'patagonia', instagram: 'patagonia', linkedin: 'patagonia_2' },
      wikipedia: { en: true, tr: false },
    });
    // Its only inception claim is deprecated, so it has none.
    expect(found.item.founded).toBeNull();
    expect(found.nameMatch).toBeNull();
    expect(found.namesakes).toEqual([]);
    // One search (the domain's first label is the name), the items, the country.
    expect(fetch.calls.map((c) => c.action)).toEqual([
      'wbsearchentities',
      'wbgetentities',
      'wbgetentities',
    ]);
    expect(fetch.mock.calls[0][1].headers['user-agent']).toMatch(
      /^AnsvisorSiteAudit\/1\.0 \(\+https:/,
    );
  });

  it('also searches by the domain when it is not the name', async () => {
    const fetch = recordedFetch();
    await lookupWikidata({ name: 'Patagonia', domains: ['patagoniaoutlet.com'] }, { fetch });
    expect(fetch.calls.filter((c) => c.action === 'wbsearchentities').map((c) => c.search)).toEqual(
      ['Patagonia', 'patagoniaoutlet'],
    );
  });

  it('never takes a namesake for the brand: no item on its domain lists them instead', async () => {
    const found = await lookupWikidata(
      { name: 'Patagonia', domains: ['patagoniaoutlet.com'] },
      { fetch: recordedFetch() },
    );
    expect(found.item).toBeNull();
    expect(found.namesakes.length).toBeGreaterThan(0);
    expect(found.namesakes.length).toBeLessThanOrEqual(3);
    expect(found.namesakes[0]).toEqual({
      qid: 'Q1507',
      label: 'Patagonia',
      description: 'region located at the southern end of South America',
    });
  });

  it('offers an item with the brand’s exact name and a website elsewhere as a possible match', async () => {
    const found = await lookupWikidata(
      { name: 'Patagonia, Inc.', domains: ['patagonia.co.uk'] },
      {
        fetch: recordedFetch({
          edit: (body, params) =>
            params.action === 'wbsearchentities' && params.search === 'Patagonia, Inc.'
              ? FIXTURE.calls[0].body
              : body,
        }),
      },
    );
    expect(found.item).toBeNull();
    expect(found.nameMatch).toMatchObject({ qid: COMPANY });
  });
});

describe('pageFacts', () => {
  it('reads the founding year and the accounts in the Organization’s sameAs', () => {
    const ctx = orgPage({
      foundingDate: '1973-01-01',
      sameAs: [
        'https://www.instagram.com/patagonia/',
        'https://x.com/patagoniaHQ',
        'https://www.linkedin.com/company/patagonia_2',
        'https://www.youtube.com/@patagonia',
      ],
    });
    expect(pageFacts(ctx, ['patagonia.com'])).toEqual({
      founded: '1973',
      accounts: { instagram: 'patagonia', x: 'patagoniaHQ', linkedin: 'patagonia_2' },
    });
  });

  it('reads nothing from another site’s page or a page without Organization markup', () => {
    expect(
      pageFacts(orgPage({ foundingDate: '1973' }, 'https://blog.example.com/'), ['patagonia.com']),
    ).toBeNull();
    expect(
      pageFacts({ url: 'https://patagonia.com/', $: cheerio.load('<p>Hi</p>') }, ['patagonia.com']),
    ).toBeNull();
  });
});

describe('evaluateBrandEntity', () => {
  it('warns when the brand’s item lacks a fact, and names what differs from the page', async () => {
    const ctx = orgPage({
      foundingDate: '1973',
      sameAs: ['https://www.instagram.com/patagonia', 'https://x.com/patagoniaHQ'],
    });
    const result = await evaluateBrandEntity(
      { ...BRAND, language: 'tr', ctx },
      { fetch: recordedFetch(), readCache: noCache },
    );
    expect(result).toMatchObject({ key: 'brand-entity', status: 'warn', score: 0.5 });
    const { evidence } = result;
    expect(evidence).toMatchObject({
      match: 'domain',
      qid: COMPANY,
      domain: 'patagonia.com',
      comparedWithPage: true,
      differs: 1,
      missing: 1,
    });
    const facts = Object.fromEntries(evidence.facts.map((f) => [f.key, f]));
    expect(facts.website).toEqual({ key: 'website', wikidata: 'patagonia.com', status: 'ok' });
    expect(facts.founded).toEqual({
      key: 'founded',
      wikidata: null,
      page: '1973',
      status: 'missing',
    });
    expect(facts.x).toMatchObject({
      wikidata: 'patagonia',
      page: 'patagoniaHQ',
      status: 'differs',
    });
    expect(facts.instagram.status).toBe('ok');
    expect(facts.country).toMatchObject({ wikidata: 'United States', status: 'ok' });
    // No evidence.reason: the report builds the finding from the facts.
    expect(evidence.reason).toBeUndefined();
  });

  it('passes when the item has its facts and they agree with the page', async () => {
    const ctx = orgPage({ foundingDate: '1973', sameAs: ['https://twitter.com/Patagonia'] });
    const result = await evaluateBrandEntity(
      { ...BRAND, ctx },
      { fetch: recordedFetch({ edit: withClaims(inception(1973)) }), readCache: noCache },
    );
    expect(result.status).toBe('pass');
    expect(result.score).toBe(1);
  });

  it('fails when no item is on the brand’s domain, listing the namesakes', async () => {
    const result = await evaluateBrandEntity(
      { ...BRAND, domains: ['patagoniaoutlet.com'] },
      { fetch: recordedFetch(), readCache: noCache },
    );
    expect(result).toMatchObject({ status: 'fail', score: 0 });
    expect(result.evidence.match).toBe('none');
    expect(result.evidence.namesakes[0].qid).toBe('Q1507');
  });

  it('is n/a when Wikidata can’t be reached, and for a brand without a domain', async () => {
    const down = await evaluateBrandEntity(BRAND, {
      fetch: recordedFetch({ status: 503 }),
      readCache: noCache,
    });
    expect(down).toMatchObject({ status: 'na', score: null, evidence: { error: 'wikidata 503' } });
    const noDomain = await evaluateBrandEntity({ ...BRAND, domains: [] }, { readCache: noCache });
    expect(noDomain.status).toBe('na');
    const noName = await evaluateBrandEntity({ ...BRAND, name: ' ' }, { readCache: noCache });
    expect(noName.status).toBe('na');
  });

  it('asks Wikidata once for a bulk run’s pages, and not at all with a lookup from today', async () => {
    const fetch = recordedFetch();
    await Promise.all(
      [1, 2, 3].map(() => evaluateBrandEntity(BRAND, { fetch, readCache: noCache })),
    );
    expect(fetch.calls).toHaveLength(3);

    clearWikidataLookups();
    const cached = await lookupWikidata(
      { name: 'Patagonia', domains: ['patagonia.com'] },
      { fetch: recordedFetch() },
    );
    const none = recordedFetch();
    const result = await evaluateBrandEntity(BRAND, { fetch: none, readCache: async () => cached });
    expect(none).not.toHaveBeenCalled();
    expect(result.evidence.qid).toBe(COMPANY);
  });
});

describe('cachedWikidata', () => {
  const now = Date.parse('2026-12-24T12:00:00Z');
  const key = lookupKey({ name: 'Patagonia', domains: ['patagonia.com'], language: 'en' });
  const audit = (id, created_at) => ({ id, brand_id: 'b1', status: 'completed', created_at });
  const lookup = (checkedAt, k = key) => ({ key: k, checkedAt, item: null, namesakes: [] });

  it('reuses the newest lookup of the last day made for the same brand facts', async () => {
    db.audits = [audit('a1', '2026-12-24T08:00:00Z'), audit('a2', '2026-12-24T10:00:00Z')];
    db.results = [
      {
        audit_id: 'a1',
        signal_key: 'brand-entity',
        evidence: { wikidata: lookup('2026-12-24T08:00:00Z') },
      },
      {
        audit_id: 'a2',
        signal_key: 'brand-entity',
        evidence: { wikidata: lookup('2026-12-24T10:00:00Z') },
      },
    ];
    expect((await cachedWikidata('b1', key, { now })).checkedAt).toBe('2026-12-24T10:00:00Z');
  });

  it('asks again after a day, or when the name, domains or language changed', async () => {
    db.audits = [audit('a1', '2026-12-24T08:00:00Z')];
    db.results = [
      {
        audit_id: 'a1',
        signal_key: 'brand-entity',
        evidence: { wikidata: lookup('2026-12-23T11:00:00Z') },
      },
    ];
    expect(await cachedWikidata('b1', key, { now })).toBeNull();
    db.results[0].evidence.wikidata = lookup('2026-12-24T08:00:00Z', 'other|patagonia.com|enwiki');
    expect(await cachedWikidata('b1', key, { now })).toBeNull();
    // An audit from before this check stored no lookup.
    db.results[0].evidence = { qid: COMPANY, label: 'Patagonia, Inc.' };
    expect(await cachedWikidata('b1', key, { now })).toBeNull();
  });
});

describe('brandEntityResult', () => {
  it('warns for an item that only has the brand’s name, naming its website', () => {
    const result = brandEntityResult({
      wikidata: {
        checkedAt: 'x',
        item: null,
        nameMatch: {
          qid: 'Q9',
          label: 'Acme',
          description: null,
          websites: ['https://www.acme.co.uk/'],
        },
        namesakes: [],
      },
      page: null,
      domains: ['acme.com'],
      name: 'Acme',
    });
    expect(result).toMatchObject({
      status: 'warn',
      evidence: { match: 'name', qid: 'Q9', website: 'acme.co.uk', domain: 'acme.com' },
    });
  });
});
