import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * How the workspace is used, in its activity log (#3891): kinds and counts
 * alone, on the plans with the log, and never an error for the caller.
 */

const inserted = [];
let plan;
let insertError;
vi.mock('../config/supabase.js', () => ({
  default: {
    from: () => ({
      insert: async (row) => {
        if (insertError) throw insertError;
        inserted.push(row);
        return { error: null };
      },
    }),
  },
}));
vi.mock('./logger.js', () => ({ default: { error: vi.fn(), warn: vi.fn(), info: vi.fn() } }));
vi.mock('./plan-guard.js', () => {
  class PlanLimitError extends Error {}
  return {
    PlanLimitError,
    getOrgPlan: async () => {
      if (plan === 'none') throw new PlanLimitError('No active plan');
      if (plan === 'down') throw new Error('database down');
      return { limits: { features: plan } };
    },
  };
});

const { default: logger } = await import('./logger.js');
const { logAuditsStarted, logExportSent, logImport } = await import('./activity-usage.js');

const by = {
  orgId: '11111111-1111-4111-8111-111111111111',
  brandId: '22222222-2222-4222-8222-222222222222',
  actorId: '33333333-3333-4333-8333-333333333333',
};
const row = { organization_id: by.orgId, brand_id: by.brandId, actor_id: by.actorId };
const AUDIT = '44444444-4444-4444-8444-444444444444';

beforeEach(() => {
  inserted.length = 0;
  plan = ['audit_log'];
  insertError = null;
  vi.clearAllMocks();
});

const all = () =>
  Promise.all([
    logAuditsStarted({ ...by, auditIds: [AUDIT] }),
    logExportSent({ ...by, app: 'google-sheets', rows: 40 }),
    logImport({ ...by, kind: 'keywords', rows: 300 }),
  ]);

describe('usage rows', () => {
  it('say what was done, with kinds and counts alone', async () => {
    await logAuditsStarted({ ...by, auditIds: [AUDIT] });
    await logAuditsStarted({ ...by, auditIds: [AUDIT, by.brandId] });
    await logAuditsStarted({ ...by, auditIds: [] });
    await logExportSent({ ...by, app: 'notion' });
    await logImport({ ...by, kind: 'bot_logs', rows: 5000 });
    const audit = { ...row, action: 'site_audit.started', target_type: 'site_audit' };
    const none = { ...row, target_type: null, target_id: null };
    expect(inserted).toEqual([
      { ...audit, target_id: AUDIT, details: { count: 1 } },
      { ...audit, target_id: null, details: { count: 2 } },
      { ...none, action: 'export.sent', details: { app: 'notion' } },
      { ...none, action: 'import.added', details: { kind: 'bot_logs', rows: 5000 } },
    ]);
  });

  it('are not written on a plan without the log, or without an active plan', async () => {
    plan = [];
    await all();
    plan = 'none';
    await all();
    expect(inserted).toEqual([]);
    expect(logger.error).not.toHaveBeenCalled();
  });

  it('never throw', async () => {
    plan = 'down';
    expect(await all()).toEqual([false, false, false]);
    plan = ['audit_log'];
    insertError = new Error('down');
    expect(await all()).toEqual([false, false, false]);
  });
});
