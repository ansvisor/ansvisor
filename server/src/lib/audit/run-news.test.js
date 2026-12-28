import { beforeEach, describe, expect, it, vi } from 'vitest';

/** What an auto-audit run found that the run before it didn't (SA-006). */

let runs;
let audits;
let fails;
let filters;

vi.mock('../../config/supabase.js', () => ({
  default: {
    from: (table) => {
      let ids = null;
      const chain = {
        select: () => chain,
        eq: (...f) => (filters.push([table, 'eq', ...f]), chain),
        neq: (...f) => (filters.push([table, 'neq', ...f]), chain),
        gte: () => chain,
        order: () => chain,
        limit: () => chain,
        in: (col, values) => {
          if (col !== 'signal_key') ids = values;
          return chain;
        },
        then: (resolve) => {
          if (table === 'site_audit_auto_runs') return resolve({ data: runs, error: null });
          const rows = table === 'site_audits' ? audits : fails;
          const key = table === 'site_audits' ? 'id' : 'audit_id';
          return resolve({ data: rows.filter((r) => ids.includes(r[key])), error: null });
        },
      };
      return chain;
    },
  },
}));

const { runNews } = await import('./run-news.js');

const audit = (id, brand_id = 'coffee', status = 'completed') => ({ id, brand_id, status });
const fail = (audit_id, signal_key) => ({ audit_id, signal_key });
const news = (own) => runNews({ orgId: 'org-1', runId: 'run-2', audits: own });

beforeEach(() => {
  runs = [{ id: 'run-1', audit_ids: ['old'] }];
  audits = [audit('old')];
  fails = [];
  filters = [];
});

describe('runNews', () => {
  it('names a critical check that failed now and not in the run before', async () => {
    fails = [fail('old', 'canonical'), fail('new', 'canonical'), fail('new', 'ai-bot-access')];
    expect((await news([audit('new')])).get('coffee')).toEqual({
      newCritical: ['ai-bot-access'],
      unreachable: false,
    });
    // Only this organization's other runs.
    expect(filters).toContainEqual(['site_audit_auto_runs', 'eq', 'organization_id', 'org-1']);
    expect(filters).toContainEqual(['site_audit_auto_runs', 'neq', 'id', 'run-2']);
  });

  it('has none while the same checks keep failing', async () => {
    fails = [fail('old', 'canonical'), fail('new', 'canonical')];
    expect((await news([audit('new')])).get('coffee').newCritical).toEqual([]);
  });

  it('counts every critical check of a first run', async () => {
    runs = [];
    fails = [fail('new', 'canonical')];
    expect((await news([audit('new')])).get('coffee').newCritical).toEqual(['canonical']);
  });

  it('compares each brand with the latest run that audited it', async () => {
    runs = [
      { id: 'run-1', audit_ids: ['old'] },
      { id: 'run-0', audit_ids: ['older-tea'] },
    ];
    audits = [audit('old'), audit('older-tea', 'tea')];
    fails = [fail('older-tea', 'canonical'), fail('new-tea', 'canonical')];
    const found = await news([audit('new'), audit('new-tea', 'tea')]);
    expect(found.get('tea').newCritical).toEqual([]);
  });

  it('tells an unreachable site once, not again while it stays so', async () => {
    const failed = [audit('new', 'coffee', 'failed')];
    expect((await news(failed)).get('coffee').unreachable).toBe(true);
    audits = [audit('old', 'coffee', 'failed')];
    expect((await news(failed)).get('coffee').unreachable).toBe(false);
  });
});
