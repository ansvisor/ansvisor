import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('./logger.js', () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }));
vi.mock('./tracking-brands.js', () => ({
  listZonedTrackingBrands: vi.fn(),
  claimDailyRun: vi.fn(),
  releaseDailyRun: vi.fn(),
}));

const { runLocalTracking } = await import('./local-tracking.js');

// 08:00 UTC: 03:00 in New York, 11:00 in Istanbul, 00:00 in Los Angeles.
const NOW = new Date('2026-12-15T08:00:00Z');

const brand = (id, zone, lastRunAt = null, org = 'org-1') => ({
  id,
  organization_id: org,
  tracking_time_zone: zone,
  daily_tracking_at: lastRunAt,
});

let deps;
beforeEach(() => {
  deps = {
    now: NOW,
    listBrands: vi.fn(async () => []),
    eligible: vi.fn(async () => true),
    claim: vi.fn(async () => true),
    release: vi.fn(async () => {}),
    queue: vi.fn(async () => {}),
  };
});

describe('runLocalTracking', () => {
  it('starts only the brands whose 03:00 it is and that have not run today', async () => {
    deps.listBrands.mockResolvedValue([
      brand('ny', 'America/New_York'),
      brand('ny-ran', 'America/New_York', '2026-12-15T08:00:01Z'),
      brand('ny-yesterday', 'America/New_York', '2026-12-14T08:00:01Z'),
      brand('istanbul', 'Europe/Istanbul'),
      brand('la', 'America/Los_Angeles'),
      brand('unknown-zone', 'Europe/Nowhere'),
    ]);

    const stats = await runLocalTracking(deps);

    expect(deps.queue.mock.calls.map(([id]) => id)).toEqual(['ny', 'ny-yesterday']);
    expect(deps.claim).toHaveBeenCalledWith(expect.objectContaining({ id: 'ny' }), NOW);
    expect(stats).toEqual({ zoned: 6, due: 2, started: 2, skipped: 0, failed: 0 });
  });

  it('neither claims nor starts a due brand the nightly checks turn down, so a later hour looks again', async () => {
    deps.listBrands.mockResolvedValue([brand('ny', 'America/New_York')]);
    deps.eligible.mockResolvedValue(false);

    const stats = await runLocalTracking(deps);

    expect(deps.claim).not.toHaveBeenCalled();
    expect(deps.queue).not.toHaveBeenCalled();
    expect(stats).toMatchObject({ due: 1, started: 0, skipped: 1 });
  });

  it('shares one plan cache across the hour, as the nightly run does', async () => {
    deps.listBrands.mockResolvedValue([
      brand('a', 'America/New_York'),
      brand('b', 'America/New_York'),
    ]);

    await runLocalTracking(deps);

    const [[, cacheA], [, cacheB]] = deps.eligible.mock.calls;
    expect(cacheA).toBe(cacheB);
  });

  it('leaves a brand another server or hour claimed first', async () => {
    deps.listBrands.mockResolvedValue([brand('ny', 'America/New_York')]);
    deps.claim.mockResolvedValue(false);

    const stats = await runLocalTracking(deps);

    expect(deps.queue).not.toHaveBeenCalled();
    expect(stats).toMatchObject({ due: 1, started: 0, skipped: 1 });
  });

  it('gives the claim back when the run cannot be queued, and goes on', async () => {
    const failing = brand('ny', 'America/New_York', '2026-12-14T08:00:00Z');
    deps.listBrands.mockResolvedValue([failing, brand('ny-2', 'America/New_York')]);
    deps.queue.mockRejectedValueOnce(new Error('jobs table down'));

    const stats = await runLocalTracking(deps);

    expect(deps.release).toHaveBeenCalledWith(failing, NOW);
    expect(deps.queue).toHaveBeenCalledTimes(2);
    expect(stats).toMatchObject({ due: 2, started: 1, failed: 1 });
  });

  it('counts a brand it could not check and goes on', async () => {
    deps.listBrands.mockResolvedValue([
      brand('a', 'America/New_York'),
      brand('b', 'America/New_York'),
    ]);
    deps.eligible.mockRejectedValueOnce(new Error('prompts unreadable'));

    const stats = await runLocalTracking(deps);

    expect(deps.queue.mock.calls.map(([id]) => id)).toEqual(['b']);
    expect(stats).toMatchObject({ due: 2, started: 1, failed: 1 });
  });

  it('starts nothing when the brands cannot be read: the hour fails, the next reads again', async () => {
    deps.listBrands.mockRejectedValue(new Error('zoned brands: down'));
    await expect(runLocalTracking(deps)).rejects.toThrow('zoned brands');
    expect(deps.queue).not.toHaveBeenCalled();
  });
});
