// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * The staff's start of the sentiment repair (00622): staff only, the input
 * checked, then the API server asked with CRON_SECRET and who asked for it.
 */

const state = vi.hoisted(() => ({ user: null as Record<string, unknown> | null }));

vi.mock('@/config/api', () => ({ API_BASE_URL: 'http://api.test' }));
vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({
    auth: { getUser: async () => ({ data: { user: state.user } }) },
  }),
}));

const { startSentimentRepair } = await import('./sentiment-repair');

const STAFF = { email: 'Staff@Ansvisor.example', email_confirmed_at: '2026-01-01T00:00:00Z' };
const input = (extra = {}) => ({
  from: '2026-12-12',
  to: '2026-12-14',
  dryRun: true,
  maxCalls: 2000,
  ...extra,
});

const fetchMock = vi.fn();

beforeEach(() => {
  state.user = STAFF;
  vi.stubEnv('STAFF_EMAILS', 'staff@ansvisor.example');
  vi.stubEnv('CRON_SECRET', 'cron-secret');
  fetchMock
    .mockReset()
    .mockImplementation(async () =>
      Response.json({ success: true, job: { id: 'job-1' } }, { status: 202 }),
    );
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe('startSentimentRepair', () => {
  it('asks the API for a count, with who asked for it', async () => {
    expect(await startSentimentRepair(input())).toEqual({ ok: true, jobId: 'job-1' });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('http://api.test/api/internal/sentiment-repair/count');
    expect(init.method).toBe('POST');
    expect(init.headers.Authorization).toBe('Bearer cron-secret');
    expect(JSON.parse(init.body)).toEqual({
      from: '2026-12-12',
      to: '2026-12-14',
      startedBy: 'staff@ansvisor.example',
    });
  });

  it('asks the API for a run, with its cap', async () => {
    expect(await startSentimentRepair(input({ dryRun: false }))).toEqual({
      ok: true,
      jobId: 'job-1',
    });

    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('http://api.test/api/internal/sentiment-repair/run');
    expect(JSON.parse(init.body)).toEqual({
      from: '2026-12-12',
      to: '2026-12-14',
      maxCalls: 2000,
      startedBy: 'staff@ansvisor.example',
    });
  });

  it('is not there for anyone but staff, nor for an unconfirmed staff address', async () => {
    for (const user of [
      null,
      { email: 'admin@example.com', email_confirmed_at: '2026-01-01T00:00:00Z' },
      { email: 'staff@ansvisor.example', email_confirmed_at: null },
    ]) {
      state.user = user;
      await expect(startSentimentRepair(input())).rejects.toThrow('Not found');
    }
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('refuses a bad range or cap before asking the API', async () => {
    for (const bad of [
      input({ from: '2026-02-30' }),
      input({ from: '2026-12-14', to: '2026-12-12' }),
      input({ from: '2025-01-01' }),
      input({ maxCalls: 0 }),
      input({ maxCalls: 100_001 }),
      input({ maxCalls: 1.5 }),
      input({ dryRun: 'yes' as unknown as boolean }),
    ]) {
      expect(await startSentimentRepair(bad)).toEqual({ ok: false, reason: 'invalid' });
    }
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('says a job is already running', async () => {
    fetchMock.mockResolvedValue(
      Response.json({ success: false, reason: 'running', job: { id: 'job-0' } }, { status: 409 }),
    );

    expect(await startSentimentRepair(input())).toEqual({ ok: false, reason: 'running' });
  });

  it('says the API is unavailable when it is down, not on this release, or has no secret', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    fetchMock.mockRejectedValueOnce(new TypeError('fetch failed'));
    expect(await startSentimentRepair(input())).toEqual({ ok: false, reason: 'unavailable' });

    fetchMock.mockResolvedValueOnce(new Response('Not found', { status: 404 }));
    expect(await startSentimentRepair(input())).toEqual({ ok: false, reason: 'unavailable' });

    vi.stubEnv('CRON_SECRET', '');
    expect(await startSentimentRepair(input())).toEqual({ ok: false, reason: 'unavailable' });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});
