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
const {
  logAuditsStarted,
  logContentWritten,
  logExportSent,
  logImport,
  logOpportunities,
  opportunityDecision,
  viaOf,
} = await import('./activity-usage.js');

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

  it('say what content was written, and through what', async () => {
    await logContentWritten({ ...by, kind: 'page', draftId: AUDIT, via: 'agent' });
    await logContentWritten({ ...by, kind: 'faqs', count: 3 });
    await logContentWritten({ ...by, kind: 'edits', count: 0, draftId: AUDIT });
    const written = { ...row, action: 'content.written' };
    expect(inserted).toEqual([
      {
        ...written,
        target_type: 'draft',
        target_id: AUDIT,
        details: { kind: 'page', count: 1, via: 'agent' },
      },
      { ...written, target_type: null, target_id: null, details: { kind: 'faqs', count: 3 } },
    ]);
  });

  it('count opportunities decided at once, one row a brand, without those decided before', async () => {
    const other = '55555555-5555-4555-8555-555555555555';
    const from = [
      { brand_id: by.brandId, status: 'new', title: 'Secret' },
      { brand_id: by.brandId, status: 'done' },
      { brand_id: by.brandId, status: 'dismissed' },
      { brand_id: other, status: 'reviewed' },
    ];
    const change = { orgId: by.orgId, actorId: by.actorId, from };
    await logOpportunities({ ...change, to: 'dismissed' });
    await logOpportunities({ ...change, to: 'reviewed' });
    const dismissed = {
      ...row,
      action: 'suggestion.dismissed',
      target_type: null,
      target_id: null,
    };
    expect(inserted).toEqual([
      { ...dismissed, details: { kind: 'opportunity', count: 2 } },
      { ...dismissed, brand_id: other, details: { kind: 'opportunity', count: 1 } },
    ]);
  });

  it('read a status change as a decision only when it is a new one', () => {
    expect(opportunityDecision('new', 'dismissed')).toBe('dismissed');
    expect(opportunityDecision('dismissed', 'dismissed')).toBeNull();
    expect(opportunityDecision('reviewed', 'sent')).toBe('accepted');
    expect(opportunityDecision('sent', 'done')).toBeNull();
    expect(opportunityDecision('dismissed', 'new')).toBeNull();
    expect(opportunityDecision('new', 'reviewed')).toBeNull();
  });

  it('take Chat or an agent from the header, and nothing else', () => {
    expect(viaOf({ headers: { 'x-activity-via': 'chat' } })).toBe('chat');
    expect(viaOf({ headers: { 'x-activity-via': 'agent' } })).toBe('agent');
    expect(viaOf({ headers: { 'x-activity-via': 'mail me at a@b.c' } })).toBeUndefined();
    expect(viaOf({ headers: {} })).toBeUndefined();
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
