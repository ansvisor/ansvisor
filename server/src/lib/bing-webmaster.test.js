import { randomBytes } from 'node:crypto';
import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Bing Webmaster Tools (#2381, 00694): a brand's own API key, checked with
 * Bing on the brand's site and kept sealed; a page submitted once when Send
 * to CMS confirms it live, after the site's daily quota is read. A
 * submission never throws, and the key is never logged.
 */

const warnings = [];
vi.mock('./logger.js', () => ({ logger: { warn: (...args) => warnings.push(args) } }));
vi.mock('../config/supabase.js', () => ({ default: {} }));

process.env.CONNECTOR_CREDENTIALS_KEY = randomBytes(32).toString('base64');

const { sealCredentials } = await import('./catalog/credentials.js');
const { BING_API, readBingWebmaster, removeBingWebmaster, saveBingWebmaster, submitPublishedPage } =
  await import('./bing-webmaster.js');

const BRAND = 'b1';
const API_KEY = 'abcdef0123456789abcdef0123456789';
const SITE = 'https://www.acme.example/';
const LIVE = 'https://www.acme.example/blog/cold-brew';
const NOW = new Date('2026-12-24T12:00:00Z');

/** Tables in memory, with the filters the module uses. */
function fakeDb(tables) {
  return {
    from: (name) => {
      tables[name] ??= [];
      const filters = [];
      let patch = null;
      let removing = false;
      const hit = () =>
        tables[name].filter((row) =>
          filters.every(([op, col, value]) =>
            op === 'is' ? (row[col] ?? null) === value : row[col] === value,
          ),
        );
      const answer = () => {
        if (removing) {
          tables[name] = tables[name].filter((row) => !hit().includes(row));
          return { error: null };
        }
        if (patch) {
          const rows = hit();
          for (const row of rows) Object.assign(row, patch);
          return { data: rows.map((row) => ({ id: row.id })), error: null };
        }
        return { data: hit(), error: null };
      };
      const chain = {
        select: () => chain,
        update: (fields) => ((patch = fields), chain),
        delete: () => ((removing = true), chain),
        upsert: async (row) => {
          tables[name] = tables[name].filter((r) => r.brand_id !== row.brand_id);
          tables[name].push({ ...row });
          return { error: null };
        },
        eq: (col, value) => (filters.push(['eq', col, value]), chain),
        is: (col, value) => (filters.push(['is', col, value]), chain),
        maybeSingle: async () => ({ data: hit()[0] ?? null, error: null }),
        then: (resolve) => resolve(answer()),
      };
      return chain;
    },
  };
}

const json = (status, body) => ({ status, json: async () => body });
const quotaOf = (daily, monthly = 1000) =>
  json(200, { d: { __type: 'UrlSubmissionQuota', DailyQuota: daily, MonthlyQuota: monthly } });

let tables;
let bing;

beforeEach(() => {
  warnings.length = 0;
  bing = vi.fn(async (url) => {
    const method = new URL(url).pathname.split('/').pop();
    return method === 'GetUrlSubmissionQuota' ? quotaOf(97, 2000) : json(200, { d: null });
  });
  tables = {
    content_drafts: [{ id: 'dr1', brand_id: BRAND, bing_submitted_at: null }],
    brand_domains: [{ brand_id: BRAND, domain: 'https://www.acme.example', is_primary: true }],
    brand_bing_webmaster: [],
  };
});

const saved = () => ({
  brand_id: BRAND,
  site_url: SITE,
  secret: sealCredentials(`bing:${BRAND}`, { apiKey: API_KEY }),
  set_at: '2026-12-20T00:00:00Z',
  key_refused_at: null,
});

describe('saving a brand’s key', () => {
  it('checks it with Bing on the brand’s site, then keeps it sealed, never in the clear', async () => {
    const db = fakeDb(tables);
    expect(await saveBingWebmaster(BRAND, API_KEY, { setBy: 'u1', db, fetch: bing })).toEqual({
      ok: true,
    });
    const [url] = bing.mock.calls[0];
    expect(String(url)).toContain(`${BING_API}/GetUrlSubmissionQuota`);
    expect(new URL(url).searchParams.get('siteUrl')).toBe(SITE);
    const row = tables.brand_bing_webmaster[0];
    expect(row).toMatchObject({ brand_id: BRAND, site_url: SITE, set_by: 'u1' });
    expect(row.secret).not.toContain(API_KEY);
  });

  it('tries the www. twin when the site was added to Bing there', async () => {
    tables.brand_domains = [{ brand_id: BRAND, domain: 'acme.example', is_primary: true }];
    bing.mockImplementation(async (url) =>
      new URL(url).searchParams.get('siteUrl') === SITE
        ? quotaOf(10)
        : json(400, { ErrorCode: 14, Message: 'NotAuthorized' }),
    );
    expect(await saveBingWebmaster(BRAND, API_KEY, { db: fakeDb(tables), fetch: bing })).toEqual({
      ok: true,
    });
    expect(tables.brand_bing_webmaster[0].site_url).toBe(SITE);
  });

  it('keeps nothing when Bing refuses the key, or the site isn’t the key’s', async () => {
    bing.mockResolvedValue(json(400, { ErrorCode: 3, Message: 'InvalidApiKey' }));
    expect(await saveBingWebmaster(BRAND, API_KEY, { db: fakeDb(tables), fetch: bing })).toEqual({
      ok: false,
      code: 'key',
    });
    bing.mockResolvedValue(json(400, { ErrorCode: 14, Message: 'NotAuthorized' }));
    expect(await saveBingWebmaster(BRAND, API_KEY, { db: fakeDb(tables), fetch: bing })).toEqual({
      ok: false,
      code: 'site',
    });
    expect(tables.brand_bing_webmaster).toHaveLength(0);
  });

  it('needs the brand’s domain', async () => {
    tables.brand_domains = [];
    expect(await saveBingWebmaster(BRAND, API_KEY, { db: fakeDb(tables), fetch: bing })).toEqual({
      ok: false,
      code: 'no_domain',
    });
    expect(bing).not.toHaveBeenCalled();
  });
});

describe('reading it for Settings', () => {
  it('answers the site and today’s quota, never the key', async () => {
    tables.brand_bing_webmaster = [saved()];
    const read = await readBingWebmaster(BRAND, { db: fakeDb(tables), fetch: bing });
    expect(read).toMatchObject({
      siteUrl: SITE,
      setAt: '2026-12-20T00:00:00Z',
      keyRefusedAt: null,
      quota: { daily: 97, monthly: 2000 },
      domainHost: 'www.acme.example',
      configured: true,
    });
    expect(JSON.stringify(read)).not.toContain(API_KEY);
  });

  it('answers it off with the host it would use', async () => {
    const read = await readBingWebmaster(BRAND, { db: fakeDb(tables), fetch: bing });
    expect(read).toMatchObject({ siteUrl: null, quota: null, domainHost: 'www.acme.example' });
    expect(bing).not.toHaveBeenCalled();
  });

  it('is turned off: the key goes', async () => {
    tables.brand_bing_webmaster = [saved()];
    await removeBingWebmaster(BRAND, { db: fakeDb(tables) });
    expect(tables.brand_bing_webmaster).toHaveLength(0);
  });
});

describe('submitting a page that went live', () => {
  const submit = (db = fakeDb(tables)) =>
    submitPublishedPage({ draftId: 'dr1', url: LIVE }, { db, fetch: bing, now: NOW });

  it('submits it once, on the brand’s site, and keeps when and what came of it', async () => {
    tables.brand_bing_webmaster = [saved()];
    expect(await submit()).toBe('submitted');
    const call = bing.mock.calls.find(([url]) => String(url).includes('/SubmitUrl'));
    expect(JSON.parse(call[1].body)).toEqual({ siteUrl: SITE, url: LIVE });
    expect(tables.content_drafts[0]).toMatchObject({
      bing_submitted_at: NOW.toISOString(),
      bing_submit_result: 'submitted',
    });
    // Read as live again: not submitted twice.
    bing.mockClear();
    expect(await submit()).toBe('already');
    expect(bing).not.toHaveBeenCalled();
  });

  it('does nothing without a key: IndexNow keeps working on its own', async () => {
    expect(await submit()).toBe('off');
    expect(bing).not.toHaveBeenCalled();
    expect(tables.content_drafts[0].bing_submitted_at).toBeNull();
  });

  it('leaves a page on another host alone', async () => {
    tables.brand_bing_webmaster = [saved()];
    expect(
      await submitPublishedPage(
        { draftId: 'dr1', url: 'https://shop.other.example/p' },
        { db: fakeDb(tables), fetch: bing, now: NOW },
      ),
    ).toBe('other_host');
    expect(bing).not.toHaveBeenCalled();
  });

  it('doesn’t submit when today’s quota is full, and doesn’t try again', async () => {
    tables.brand_bing_webmaster = [saved()];
    bing.mockResolvedValue(quotaOf(0));
    expect(await submit()).toBe('quota');
    expect(bing.mock.calls.some(([url]) => String(url).includes('/SubmitUrl'))).toBe(false);
    expect(tables.content_drafts[0].bing_submit_result).toBe('quota');
    expect(await submit()).toBe('already');
  });

  it('marks the key refused when Bing no longer takes it', async () => {
    tables.brand_bing_webmaster = [saved()];
    bing.mockResolvedValue(json(400, { ErrorCode: 3, Message: 'InvalidApiKey' }));
    expect(await submit()).toBe('refused');
    expect(tables.brand_bing_webmaster[0].key_refused_at).toBe(NOW.toISOString());
    expect(tables.content_drafts[0].bing_submit_result).toBe('refused');
  });

  it('never throws, and never logs the key or the address it was sent to', async () => {
    tables.brand_bing_webmaster = [saved()];
    bing.mockImplementation(async (url) => {
      if (String(url).includes('/SubmitUrl')) throw new TypeError(`fetch failed: ${url}`);
      return quotaOf(5);
    });
    expect(await submit()).toBe('failed');
    expect(tables.content_drafts[0].bing_submit_result).toBe('failed');
    bing.mockResolvedValue(json(400, { ErrorCode: 8, Message: 'InvalidParameter' }));
    tables.content_drafts[0].bing_submitted_at = null;
    expect(await submit()).toBe('refused');
    expect(JSON.stringify(warnings)).not.toContain(API_KEY);
    expect(JSON.stringify(warnings)).not.toContain('apikey');
  });
});
