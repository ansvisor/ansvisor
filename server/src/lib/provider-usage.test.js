import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const db = vi.hoisted(() => ({ rpc: vi.fn() }));

vi.mock('../config/supabase.js', () => ({ default: { rpc: (...args) => db.rpc(...args) } }));
vi.mock('./logger.js', () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }));

const {
  refusalKind,
  noteProviderCredits,
  noteProviderRefusal,
  onCreditRefusal,
  flushProviderUsage,
  resetProviderUsage,
} = await import('./provider-usage.js');

const NOW = Date.parse('2026-12-15T03:12:00Z');

beforeEach(() => {
  resetProviderUsage();
  db.rpc.mockReset();
  db.rpc.mockResolvedValue({ error: null });
});
afterEach(() => resetProviderUsage());

describe('refusalKind', () => {
  it('reads 402 and the out-of-credit code as credits', () => {
    expect(refusalKind({ status: 402 })).toBe('credits');
    expect(refusalKind({ status: 400, code: 'INSUFFICIENT_CREDITS' })).toBe('credits');
  });
  it('tells a rate limit, a server error and anything else apart', () => {
    expect(refusalKind({ status: 429 })).toBe('rateLimit');
    expect(refusalKind({ status: 503 })).toBe('server');
    expect(refusalKind({ status: 401 })).toBe('other');
    expect(refusalKind(new Error('fetch failed'))).toBe('other');
    expect(refusalKind(null)).toBe('other');
  });
});

describe('the counts', () => {
  it('sums credits and refusals per day and provider in one write each', async () => {
    noteProviderCredits('a', 5, NOW);
    noteProviderCredits('a', '3', NOW);
    noteProviderCredits('a', -1, NOW);
    noteProviderCredits('a', null, NOW);
    noteProviderRefusal('a', { status: 429 }, NOW);
    noteProviderRefusal('a', { status: 402, balance: 9 }, NOW);
    noteProviderRefusal('a', { status: 402, balance: 2 }, NOW + 60_000);
    noteProviderRefusal('b', { status: 500 }, NOW);
    await flushProviderUsage();

    expect(db.rpc).toHaveBeenCalledTimes(2);
    const a = db.rpc.mock.calls.find(([, p]) => p.p_provider === 'a')[1];
    expect(a).toMatchObject({
      p_day: '2026-12-15',
      p_credits: 8,
      p_refused_credits: 2,
      p_refused_rate_limit: 1,
      p_refused_server: 0,
      p_first_credit_refusal_at: '2026-12-15T03:12:00.000Z',
      p_last_credit_refusal_at: '2026-12-15T03:13:00.000Z',
      p_balance: 2,
    });
    expect(db.rpc.mock.calls.find(([, p]) => p.p_provider === 'b')[1].p_refused_server).toBe(1);

    db.rpc.mockClear();
    await flushProviderUsage();
    expect(db.rpc).not.toHaveBeenCalled();
  });

  it('keeps a batch that failed to write for the next flush', async () => {
    noteProviderCredits('a', 5, NOW);
    db.rpc.mockResolvedValueOnce({ error: { message: 'down' } });
    await flushProviderUsage();
    noteProviderCredits('a', 2, NOW);
    await flushProviderUsage();
    expect(db.rpc).toHaveBeenLastCalledWith(
      'tracking_provider_note',
      expect.objectContaining({ p_credits: 7 }),
    );
  });

  it('splits counts at UTC midnight', async () => {
    noteProviderCredits('a', 1, Date.parse('2026-12-15T23:59:00Z'));
    noteProviderCredits('a', 1, Date.parse('2026-12-16T00:01:00Z'));
    await flushProviderUsage();
    expect(db.rpc.mock.calls.map(([, p]) => p.p_day).sort()).toEqual(['2026-12-15', '2026-12-16']);
  });
});

describe('a credit refusal', () => {
  it('calls the handler at most once a minute', async () => {
    const handler = vi.fn().mockResolvedValue();
    onCreditRefusal(handler);
    noteProviderRefusal('a', { status: 402 }, NOW);
    noteProviderRefusal('a', { status: 402 }, NOW + 30_000);
    noteProviderRefusal('a', { status: 429 }, NOW + 90_000);
    noteProviderRefusal('a', { status: 402 }, NOW + 61_000);
    await Promise.resolve();
    await Promise.resolve();
    expect(handler).toHaveBeenCalledTimes(2);
    expect(handler).toHaveBeenCalledWith({ provider: 'a', now: NOW });
  });
});
