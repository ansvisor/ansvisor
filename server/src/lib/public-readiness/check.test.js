import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../config/supabase.js', () => ({ default: {} }));
const { LIMITS, checkSite, visitorCode } = await import('./check.js');

const store = { claim: vi.fn(), finish: vi.fn(), answer: vi.fn() };
const run = vi.fn();
const check = (domain, ip = '203.0.113.7') =>
  checkSite(domain, { ip }, { store, run, waitMs: 60, pollMs: 5 });
const done = { status: 'done', result: { level: 3, of: 5 } };

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', 'test-key');
});

describe('checkSite', () => {
  it('reads a claimed site once and stores the answer under its claim', async () => {
    store.claim.mockResolvedValue({ code: 'claimed', claim: 'c1' });
    run.mockResolvedValue(done);
    expect(await check('https://www.Brewline.example/x')).toEqual({
      status: 200,
      body: { code: 'ready', domain: 'brewline.example', result: done.result },
    });
    expect(run).toHaveBeenCalledExactlyOnceWith('brewline.example');
    expect(store.finish).toHaveBeenCalledWith('brewline.example', 'c1', done);
  });

  it('answers from the day’s row without reading, a failed one too', async () => {
    store.claim.mockResolvedValue({
      code: 'ready',
      status: 'failed',
      result: { reason: 'timeout' },
    });
    expect((await check('brewline.example')).body).toEqual({
      code: 'unreadable',
      domain: 'brewline.example',
      reason: 'timeout',
    });
    expect(run).not.toHaveBeenCalled();
  });

  it('leaves the list of every check to the comparison', async () => {
    const result = { ...done.result, checks: [{ key: 'robots', status: 'pass' }] };
    store.claim.mockResolvedValue({ code: 'ready', status: 'done', result });
    expect((await check('brewline.example')).body.result).toEqual(done.result);
  });

  it('waits for another visitor’s read of the same site', async () => {
    store.claim.mockResolvedValue({ code: 'reading' });
    store.answer.mockResolvedValueOnce(null).mockResolvedValueOnce(done);
    expect((await check('brewline.example')).body.code).toBe('ready');
    expect(run).not.toHaveBeenCalled();
  });

  it('gives up waiting in time', async () => {
    store.claim.mockResolvedValue({ code: 'reading' });
    store.answer.mockResolvedValue(null);
    expect(await check('brewline.example')).toEqual({ status: 503, body: { code: 'busy' } });
  });

  it.each([
    [{ code: 'visitor_limit', retry_after: 90 }, 429, { code: 'visitor_limit', retryAfter: 90 }],
    [{ code: 'daily_limit' }, 503, { code: 'daily_limit' }],
    [{ code: 'busy' }, 503, { code: 'busy' }],
  ])('reads nothing at a limit: %j', async (claim, status, body) => {
    store.claim.mockResolvedValue(claim);
    expect(await check('brewline.example')).toEqual({ status, body });
    expect(run).not.toHaveBeenCalled();
  });

  it('refuses a private address before it asks the database', async () => {
    expect(await check('192.168.1.10')).toEqual({ status: 422, body: { code: 'invalid' } });
    expect(store.claim).not.toHaveBeenCalled();
  });

  it('asks with the approved limits and a code in place of the address', async () => {
    store.claim.mockResolvedValue({ code: 'busy' });
    await check('brewline.example', '203.0.113.7');
    const [, visitor, limits] = store.claim.mock.calls[0];
    expect(limits).toBe(LIMITS);
    expect(LIMITS).toMatchObject({ hourly: 5, daily: 300, atOnce: 3 });
    expect(visitor).toMatch(/^[0-9a-f]{64}$/);
  });
});

describe('visitorCode', () => {
  it('is one code per address, or per IPv6 network, and another with another key', () => {
    expect(visitorCode('203.0.113.7')).toBe(visitorCode('203.0.113.7'));
    expect(visitorCode('203.0.113.7')).not.toBe(visitorCode('203.0.113.8'));
    expect(visitorCode('2001:470:1:2::1')).toBe(visitorCode('2001:470:1:2:ffff::9'));
    expect(visitorCode('203.0.113.7', 'other')).not.toBe(visitorCode('203.0.113.7'));
  });
  it('fails without a key, never a plain code', () => {
    vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', '');
    expect(() => visitorCode('203.0.113.7')).toThrow();
  });
});
