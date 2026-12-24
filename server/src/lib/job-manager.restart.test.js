import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * The jobs a restart cut off (2026-12-15): a tracking run with attempts left
 * waits to run again, so a release no longer loses a first run until the
 * next night; any other job, or a run out of attempts, fails as before.
 */

const db = vi.hoisted(() => ({ active: [], readError: null, writes: [] }));
vi.mock('../config/supabase.js', () => ({
  default: {
    from: (table) => {
      const call = { table, filters: [] };
      const chain = {
        select: () => chain,
        update: (patch) => {
          call.patch = patch;
          db.writes.push(call);
          return chain;
        },
        eq: (column, value) => {
          call.filters.push([column, value]);
          return chain;
        },
        in: (column, values) => {
          call.filters.push([column, values]);
          return chain;
        },
        then: (resolve, reject) => {
          const ids = call.filters.find(([column]) => column === 'id')?.[1] ?? [];
          const answer = call.patch
            ? { data: ids.map((id) => ({ id })), error: null }
            : { data: db.readError ? null : db.active, error: db.readError };
          return Promise.resolve(answer).then(resolve, reject);
        },
      };
      return chain;
    },
  },
}));
vi.mock('./logger.js', () => ({ default: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }));

const { cleanupStaleJobs, RESTART_REASON } = await import('./job-manager.js');

const job = (id, type, attempts, maxAttempts = 3) => ({
  id,
  type,
  attempts,
  max_attempts: maxAttempts,
});

beforeEach(() => {
  db.active = [];
  db.readError = null;
  db.writes = [];
});

describe('cleanupStaleJobs', () => {
  it('puts a tracking run cut off by the restart back in the queue, and fails the rest', async () => {
    db.active = [
      job('first-run', 'tracking', 1),
      job('nightly', 'tracking', 2),
      job('worn-out', 'tracking', 3),
      job('article', 'content', 1),
    ];
    await cleanupStaleJobs();

    expect(db.writes).toEqual([
      {
        table: 'jobs',
        patch: expect.objectContaining({ status: 'waiting', failed_reason: RESTART_REASON }),
        filters: [
          ['id', ['first-run', 'nightly']],
          ['status', 'active'],
        ],
      },
      {
        table: 'jobs',
        patch: expect.objectContaining({ status: 'failed', failed_reason: RESTART_REASON }),
        filters: [
          ['id', ['worn-out', 'article']],
          ['status', 'active'],
        ],
      },
    ]);
  });

  it('writes nothing when no job was running', async () => {
    await cleanupStaleJobs();
    expect(db.writes).toEqual([]);
  });

  it('writes nothing when the jobs cannot be read', async () => {
    db.active = [job('first-run', 'tracking', 1)];
    db.readError = { message: 'timeout' };
    await cleanupStaleJobs();
    expect(db.writes).toEqual([]);
  });
});
