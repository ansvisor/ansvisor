import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('./logger.js', () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));

const { logger } = await import('./logger.js');
const {
  requestVisibilityCacheDrop,
  requestVisibilityPrewarm,
  resetVisibilityPrewarm,
  visibilityPrewarmEnabled,
  DEDUPE_MS,
} = await import('./visibility-prewarm.js');

/** Asking the web app to pre-warm the Visibility cache after a stamp (visibility-prewarm.js). */

const ENV = {
  VISIBILITY_PREWARM_ENABLED: 'true',
  PUBLIC_APP_URL: 'https://app.example.com/some/path',
  CRON_SECRET: 'cron-secret',
};
const STAMP = '2026-11-29T11:59:00.000Z';

function okFetch(body = { ok: true, views: { 'insights:24h': { result: 'stored', ms: 5 } } }) {
  return vi.fn(async () => ({ ok: true, status: 200, json: async () => body }));
}

const request = (over = {}) => ({
  brandId: 'b1',
  runId: 'run-1',
  completedAt: STAMP,
  rollups: true,
  perception: Promise.resolve(true),
  ...over,
});

beforeEach(() => {
  resetVisibilityPrewarm();
  vi.clearAllMocks();
});

describe('visibilityPrewarmEnabled', () => {
  it('needs the switch, the web app’s address and the secret', () => {
    expect(visibilityPrewarmEnabled(ENV)).toBe(true);
    expect(visibilityPrewarmEnabled({ ...ENV, VISIBILITY_PREWARM_ENABLED: '1' })).toBe(false);
    expect(visibilityPrewarmEnabled({ ...ENV, PUBLIC_APP_URL: '' })).toBe(false);
    expect(visibilityPrewarmEnabled({ ...ENV, CRON_SECRET: undefined })).toBe(false);
  });
});

describe('requestVisibilityPrewarm', () => {
  it('posts the brand, run and stamp to the web, with the secret, once Perception is done', async () => {
    const fetchImpl = okFetch();
    await requestVisibilityPrewarm(request(), { env: ENV, fetchImpl });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    const [url, init] = fetchImpl.mock.calls[0];
    expect(url).toBe('https://app.example.com/api/internal/visibility-prewarm');
    expect(init.method).toBe('POST');
    expect(init.headers.Authorization).toBe('Bearer cron-secret');
    expect(init.signal).toBeInstanceOf(AbortSignal);
    expect(JSON.parse(init.body)).toEqual({
      brandId: 'b1',
      runId: 'run-1',
      completedAt: STAMP,
      perception: true,
    });
    expect(logger.info).toHaveBeenCalledWith(
      expect.objectContaining({ brandId: 'b1', status: 200, stored: 1 }),
      '[visibility/prewarm] the web answered',
    );
  });

  it('says Perception is not fresh when its refresh failed or took too long', async () => {
    const fetchImpl = okFetch();
    await requestVisibilityPrewarm(request({ perception: Promise.resolve(false) }), {
      env: ENV,
      fetchImpl,
    });
    await requestVisibilityPrewarm(
      request({ completedAt: '2026-11-29T12:30:00.000Z', perception: new Promise(() => {}) }),
      { env: ENV, fetchImpl, perceptionWaitMs: 10 },
    );
    await requestVisibilityPrewarm(
      request({
        completedAt: '2026-11-29T13:00:00.000Z',
        perception: Promise.reject(new Error('x')),
      }),
      { env: ENV, fetchImpl },
    );
    expect(fetchImpl.mock.calls.map(([, init]) => JSON.parse(init.body).perception)).toEqual([
      false,
      false,
      false,
    ]);
  });

  it('asks nothing when off, unconfigured, or the rollups did not all refresh', async () => {
    const fetchImpl = okFetch();
    await requestVisibilityPrewarm(request(), { env: {}, fetchImpl });
    await requestVisibilityPrewarm(request(), {
      env: { ...ENV, VISIBILITY_PREWARM_ENABLED: 'false' },
      fetchImpl,
    });
    await requestVisibilityPrewarm(request(), { env: { ...ENV, CRON_SECRET: '' }, fetchImpl });
    await requestVisibilityPrewarm(request(), { env: { ...ENV, PUBLIC_APP_URL: '' }, fetchImpl });
    await requestVisibilityPrewarm(request({ rollups: false }), { env: ENV, fetchImpl });
    await requestVisibilityPrewarm(request({ completedAt: null }), { env: ENV, fetchImpl });
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('never throws or rejects, whatever the web does', async () => {
    const down = vi.fn(async () => {
      throw Object.assign(new Error('timeout'), { name: 'TimeoutError' });
    });
    await expect(requestVisibilityPrewarm(request(), { env: ENV, fetchImpl: down })).resolves.toBe(
      undefined,
    );
    expect(logger.warn).toHaveBeenCalledWith(
      expect.objectContaining({ err: 'TimeoutError', brandId: 'b1' }),
      '[visibility/prewarm] the web did not answer',
    );

    const refused = vi.fn(async () => ({
      ok: false,
      status: 401,
      json: async () => {
        throw new Error('not json');
      },
    }));
    await expect(
      requestVisibilityPrewarm(request({ completedAt: '2026-11-29T12:30:00.000Z' }), {
        env: ENV,
        fetchImpl: refused,
      }),
    ).resolves.toBe(undefined);
    expect(logger.warn).toHaveBeenCalledWith(
      expect.objectContaining({ status: 401 }),
      '[visibility/prewarm] the web answered',
    );

    // Even a broken environment.
    const env = {
      get VISIBILITY_PREWARM_ENABLED() {
        throw new Error('boom');
      },
    };
    expect(() => requestVisibilityPrewarm(request(), { env })).not.toThrow();
    await expect(requestVisibilityPrewarm(request(), { env })).resolves.toBe(undefined);
  });

  it('drops the same stamp asked again within the window', async () => {
    const fetchImpl = okFetch();
    let now = 1_000_000;
    const options = { env: ENV, fetchImpl, now: () => now };
    await requestVisibilityPrewarm(request(), options);
    await requestVisibilityPrewarm(request(), options);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    now += DEDUPE_MS + 1;
    await requestVisibilityPrewarm(request(), options);
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  it('runs one call a brand at a time, then only the latest stamp waiting', async () => {
    let release;
    const first = new Promise((resolve) => {
      release = resolve;
    });
    const bodies = [];
    const fetchImpl = vi.fn(async (_url, init) => {
      bodies.push(JSON.parse(init.body).completedAt);
      if (bodies.length === 1) await first;
      return { ok: true, status: 200, json: async () => ({ ok: true, views: {} }) };
    });
    const options = { env: ENV, fetchImpl };
    const a = requestVisibilityPrewarm(request({ completedAt: 'A' }), options);
    await new Promise((r) => setTimeout(r, 5));
    const b = requestVisibilityPrewarm(request({ completedAt: 'B' }), options);
    const c = requestVisibilityPrewarm(request({ completedAt: 'C' }), options);
    // Another brand isn't held up.
    await requestVisibilityPrewarm(request({ brandId: 'b2', completedAt: 'A' }), options);
    await b; // replaced by C: settled without a call
    expect(bodies).toEqual(['A', 'A']);
    release();
    await Promise.all([a, c]);
    expect(bodies).toEqual(['A', 'A', 'C']);
  });
});

describe('requestVisibilityCacheDrop', () => {
  it("posts the brand to the web's drop, with the secret, the pre-warm switch aside", async () => {
    const fetchImpl = okFetch({ ok: true });
    await requestVisibilityCacheDrop('b1', {
      env: { ...ENV, VISIBILITY_PREWARM_ENABLED: undefined },
      fetchImpl,
    });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    const [url, init] = fetchImpl.mock.calls[0];
    expect(url).toBe('https://app.example.com/api/internal/visibility-invalidate');
    expect(init.method).toBe('POST');
    expect(init.headers.Authorization).toBe('Bearer cron-secret');
    expect(JSON.parse(init.body)).toEqual({ brandId: 'b1' });
  });

  it('asks nothing without the web’s address or the secret', async () => {
    const fetchImpl = okFetch();
    await requestVisibilityCacheDrop('b1', { env: { ...ENV, PUBLIC_APP_URL: '' }, fetchImpl });
    await requestVisibilityCacheDrop('b1', { env: { ...ENV, CRON_SECRET: '' }, fetchImpl });
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('never rejects when the web does not answer', async () => {
    const fetchImpl = vi.fn(async () => {
      throw new Error('ECONNREFUSED');
    });
    await expect(requestVisibilityCacheDrop('b1', { env: ENV, fetchImpl })).resolves.toBe(
      undefined,
    );
    expect(logger.warn).toHaveBeenCalled();
  });
});
