import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../config/supabase.js', () => ({ default: {} }));
const { LIMITS } = await import('./check.js');
const { COMPARISON, compareSites, openComparison } = await import('./compare.js');

const store = {
  claimPair: vi.fn(),
  keepComparison: vi.fn(),
  comparison: vi.fn(),
  finish: vi.fn(),
  answer: vi.fn(),
};
const run = vi.fn();
const compare = (site, rival, ip = '203.0.113.7') =>
  compareSites({ site, rival }, { ip }, { store, run, waitMs: 60, pollMs: 5 });

const ID = '8d6f0f3e-6f5b-4f0e-9f0a-2f4f1d3c5b7a';
const NOW = '2026-12-25T18:00:00.000Z';
const level = (n) => ({
  level: n,
  of: 5,
  levels: [],
  checks: [{ key: 'robots', level: 'reachable', status: 'pass' }],
  fixes: [],
  more: 0,
  pages: ['/'],
});
const done = (n) => ({ status: 'done', result: level(n) });
const kept = (n, claim) => ({ code: 'ready', claim, checked_at: NOW, ...done(n) });
const claims = (...both) => ({ code: 'claims', claims: both });

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', 'test-key');
  store.keepComparison.mockResolvedValue({ id: ID, created_at: NOW });
});

describe('compareSites', () => {
  it('reads both claimed sites once and keeps what it shows for the link', async () => {
    store.claimPair.mockResolvedValue(
      claims({ code: 'claimed', claim: 'c1' }, { code: 'claimed', claim: 'c2' }),
    );
    run.mockImplementation(async (d) => done(d === 'brewline.example' ? 3 : 4));
    const { status, body } = await compare('https://www.Brewline.example/x', 'northbound.example');
    expect(status).toBe(200);
    expect(body).toMatchObject({
      code: 'ready',
      id: ID,
      keptUntil: '2027-01-24T18:00:00.000Z',
      site: { domain: 'brewline.example', level: 3 },
      rival: { domain: 'northbound.example', level: 4 },
    });
    expect(Object.keys(body.site)).toEqual([
      'domain',
      'checkedAt',
      'level',
      'of',
      'levels',
      'checks',
    ]);
    expect(run.mock.calls).toEqual([['brewline.example'], ['northbound.example']]);
    expect(store.finish).toHaveBeenCalledWith('northbound.example', 'c2', done(4));
    const [what, daily] = store.keepComparison.mock.calls[0];
    expect(what).toEqual({
      site: 'brewline.example',
      rival: 'northbound.example',
      siteClaim: 'c1',
      rivalClaim: 'c2',
      result: { site: body.site, rival: body.rival },
    });
    expect(daily).toBe(COMPARISON.daily);
    // Nothing about the visitor is kept with it.
    expect(JSON.stringify(what)).not.toContain('203.0.113.7');
  });

  it('reads nothing when both answers are kept', async () => {
    store.claimPair.mockResolvedValue(claims(kept(3, 'c1'), kept(4, 'c2')));
    const { body } = await compare('brewline.example', 'northbound.example');
    expect(body.site).toMatchObject({ level: 3, checkedAt: NOW });
    expect(run).not.toHaveBeenCalled();
    expect(store.finish).not.toHaveBeenCalled();
  });

  it('shows the other site when one can’t be read', async () => {
    store.claimPair.mockResolvedValue(claims(kept(3, 'c1'), { code: 'claimed', claim: 'c2' }));
    run.mockResolvedValue({ status: 'failed', result: { reason: 'moved', to: 'other.example' } });
    const { status, body } = await compare('brewline.example', 'northbound.example');
    expect(status).toBe(200);
    expect(body.site.level).toBe(3);
    expect(body.rival).toMatchObject({
      domain: 'northbound.example',
      reason: 'moved',
      to: 'other.example',
    });
  });

  it('waits for another visitor’s read, with that read’s claim', async () => {
    store.claimPair.mockResolvedValue(claims(kept(3, 'c1'), { code: 'reading' }));
    store.answer
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ ...done(4), claim: 'c9', created_at: NOW });
    expect((await compare('brewline.example', 'northbound.example')).body.rival.level).toBe(4);
    expect(store.keepComparison.mock.calls[0][0].rivalClaim).toBe('c9');
    expect(run).not.toHaveBeenCalled();
  });

  it('is busy when that read doesn’t end, or its answer has no checks', async () => {
    store.claimPair.mockResolvedValue(claims(kept(3, 'c1'), { code: 'reading' }));
    store.answer.mockResolvedValue(null);
    const busy = { status: 503, body: { code: 'busy' } };
    expect(await compare('brewline.example', 'northbound.example')).toEqual(busy);
    const { checks: _checks, ...old } = level(4);
    store.answer.mockResolvedValue({ status: 'done', result: old, claim: 'c9', created_at: NOW });
    expect(await compare('brewline.example', 'northbound.example')).toEqual(busy);
    expect(store.keepComparison).not.toHaveBeenCalled();
  });

  it.each([
    [{ code: 'visitor_limit', retry_after: 90 }, 429, { code: 'visitor_limit', retryAfter: 90 }],
    [{ code: 'daily_limit' }, 503, { code: 'daily_limit' }],
    [{ code: 'busy' }, 503, { code: 'busy' }],
    [{ code: 'hidden', site: 1 }, 200, { code: 'hidden', domain: 'northbound.example' }],
  ])('reads neither site at %j', async (claim, status, body) => {
    store.claimPair.mockResolvedValue(claim);
    expect(await compare('brewline.example', 'northbound.example')).toEqual({ status, body });
    expect(run).not.toHaveBeenCalled();
  });

  it.each([
    ['10.0.0.1', 'northbound.example', { code: 'invalid', field: 'site' }],
    ['brewline.example', 'printer.local', { code: 'invalid', field: 'rival' }],
    ['brewline.example', undefined, { code: 'invalid', field: 'rival' }],
    ['brewline.example', 'https://WWW.brewline.example/shop', { code: 'same' }],
  ])('refuses %s with %s before it asks the database', async (site, rival, body) => {
    expect(await compare(site, rival)).toEqual({ status: 422, body });
    expect(store.claimPair).not.toHaveBeenCalled();
  });

  it('asks with the free page’s limits, both sites at once', async () => {
    store.claimPair.mockResolvedValue({ code: 'busy' });
    await compare('brewline.example', 'northbound.example');
    const [sites, visitor, limits] = store.claimPair.mock.calls[0];
    expect(sites).toEqual(['brewline.example', 'northbound.example']);
    expect(visitor).toMatch(/^[0-9a-f]{64}$/);
    expect(limits).toBe(LIMITS);
  });

  it('shows the comparison without a link when the day’s are all kept', async () => {
    store.claimPair.mockResolvedValue(claims(kept(3, 'c1'), kept(4, 'c2')));
    store.keepComparison.mockResolvedValue(null);
    const { body } = await compare('brewline.example', 'northbound.example');
    expect(body.code).toBe('ready');
    expect(body.id).toBeUndefined();
  });

  it('stores the other read even when one can’t be stored', async () => {
    store.claimPair.mockResolvedValue(
      claims({ code: 'claimed', claim: 'c1' }, { code: 'claimed', claim: 'c2' }),
    );
    run.mockResolvedValue(done(3));
    store.finish.mockRejectedValueOnce(new Error('db')).mockResolvedValueOnce(undefined);
    await expect(compare('brewline.example', 'northbound.example')).rejects.toThrow('db');
    expect(store.finish).toHaveBeenCalledTimes(2);
  });
});

describe('openComparison', () => {
  it('shows what was kept and reads nothing', async () => {
    const result = { site: { domain: 'a.example' }, rival: { domain: 'b.example' } };
    store.comparison.mockResolvedValue({ id: ID, created_at: NOW, result });
    expect(await openComparison(ID, { store })).toEqual({
      status: 200,
      body: { code: 'ready', id: ID, keptUntil: '2027-01-24T18:00:00.000Z', ...result },
    });
    expect(store.claimPair).not.toHaveBeenCalled();
  });

  it('says it is gone when it isn’t kept, and asks the database for real ids only', async () => {
    store.comparison.mockResolvedValue(null);
    expect(await openComparison(ID, { store })).toEqual({ status: 404, body: { code: 'gone' } });
    store.comparison.mockClear();
    for (const id of ['', 'x', `${ID}'`, ID.toUpperCase(), { a: 1 }, null]) {
      expect((await openComparison(id, { store })).status).toBe(404);
    }
    expect(store.comparison).not.toHaveBeenCalled();
  });
});
