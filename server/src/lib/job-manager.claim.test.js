import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Claiming a waiting job (#4042): the move to 'active' and the attempt count
 * are one write, so a server going down in between can't lose the count, and
 * only one of two claims gets the job.
 */

const db = vi.hoisted(() => ({ row: null, writes: 0, failOn: null, beforeWrite: null }));
vi.mock('../config/supabase.js', () => ({
  default: {
    from: () => {
      const filters = [];
      let patch = null;
      const chain = {
        select: () => chain,
        update: (value) => {
          patch = value;
          return chain;
        },
        eq: (column, value) => {
          filters.push([column, value]);
          return chain;
        },
        maybeSingle: async () => {
          if (patch) {
            db.beforeWrite?.();
            db.writes += 1;
          }
          if (db.failOn === (patch ? 'write' : 'read')) {
            return { data: null, error: { message: 'timeout' } };
          }
          const found = db.row && filters.every(([column, value]) => db.row[column] === value);
          if (!found) return { data: null, error: null };
          if (patch) db.row = { ...db.row, ...patch };
          return { data: { ...db.row }, error: null };
        },
      };
      return chain;
    },
  },
}));
vi.mock('./logger.js', () => ({ default: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }));

const { claimWaitingJob } = await import('./job-manager.js');

beforeEach(() => {
  db.row = { id: 'j1', status: 'waiting', attempts: 1, max_attempts: 3 };
  db.writes = 0;
  db.failOn = null;
  db.beforeWrite = null;
});

describe('claimWaitingJob', () => {
  it('starts the job and counts the attempt in one write', async () => {
    const job = await claimWaitingJob('j1');
    expect(job).toMatchObject({ id: 'j1', status: 'active', attempts: 2 });
    expect(db.row).toMatchObject({ status: 'active', attempts: 2 });
    expect(db.writes).toBe(1);
  });

  it('gives the job to only one of two claims', async () => {
    const claims = await Promise.all([claimWaitingJob('j1'), claimWaitingJob('j1')]);
    expect(claims.filter(Boolean)).toHaveLength(1);
    expect(db.row.attempts).toBe(2);
  });

  it('leaves a job cancelled between the read and the write', async () => {
    db.beforeWrite = () => {
      db.row.status = 'cancelled';
    };
    expect(await claimWaitingJob('j1')).toBeNull();
    expect(db.row).toMatchObject({ status: 'cancelled', attempts: 1 });
  });

  it('claims nothing when the job is not waiting', async () => {
    db.row.status = 'active';
    expect(await claimWaitingJob('j1')).toBeNull();
    expect(db.writes).toBe(0);
  });

  it.each(['read', 'write'])('claims nothing when the %s fails', async (step) => {
    db.failOn = step;
    expect(await claimWaitingJob('j1')).toBeNull();
    expect(db.row).toMatchObject({ status: 'waiting', attempts: 1 });
  });
});
