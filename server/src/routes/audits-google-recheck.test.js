import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import express from 'express';

/**
 * POST /api/audits/:id/google-eligibility/recheck — "Mark fixed" on a check
 * of Google's AI Overviews & AI Mode eligibility: the page read again now
 * (google-recheck.js) and the group kept on the audit, the audit's own
 * main-text hash and dateModified kept for the page's next audit.
 */

let audits;
let writes;
let server;
let baseUrl;
const recheck = vi.fn();
const assertBrandAccess = vi.fn();

function query(table) {
  const filters = {};
  let update = null;
  const builder = {
    select: () => builder,
    update: (values) => ((update = values), builder),
    eq: (col, val) => ((filters[col] = val), builder),
    maybeSingle: () => builder,
    then: (resolve) => {
      if (update) {
        writes.push({ table, values: update, filters: { ...filters } });
        return resolve({ data: null, error: null });
      }
      return resolve({ data: audits.find((a) => a.id === filters.id) ?? null, error: null });
    },
  };
  return builder;
}

async function startApp() {
  vi.resetModules();
  vi.doMock('../config/supabase.js', () => ({ default: { from: (t) => query(t) } }));
  vi.doMock('../lib/access.js', () => ({ assertBrandAccess, assertAllBrands: vi.fn() }));
  vi.doMock('../lib/plan-guard.js', () => ({
    requireFeature: () => (req, res, next) => next(),
    enforceSiteAuditQuota: vi.fn(),
    getSiteAuditQuotaStatus: vi.fn(),
    getOrgIdForUser: vi.fn(),
    PlanLimitError: class PlanLimitError extends Error {},
  }));
  vi.doMock('../lib/audit/google-recheck.js', () => ({ recheckGoogleEligibility: recheck }));
  vi.doMock('../lib/logger.js', () => {
    const logger = { info: vi.fn(), warn: vi.fn(), error: vi.fn() };
    return { default: logger, logger };
  });
  const { default: router } = await import('./audits.js');
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    req.user = { id: 'u1' };
    req.log = { error: vi.fn(), info: vi.fn() };
    next();
  });
  app.use('/api/audits', router);
  await new Promise((resolve) => {
    server = app.listen(0, resolve);
  });
  baseUrl = `http://127.0.0.1:${server.address().port}/api/audits`;
}

const STORED = {
  version: 1,
  checkedAt: '2026-11-30T10:00:00.000Z',
  checks: [{ key: 'google-indexable', status: 'fail', findings: [], fixes: [] }],
  info: ['search_console'],
  mainHash: 'hash-of-the-audit',
  mainWords: 420,
  dateModified: '2026-11-01',
};
const NOW_FIXED = {
  version: 1,
  checkedAt: '2026-12-01T09:00:00.000Z',
  checks: [{ key: 'google-indexable', status: 'pass', findings: [], fixes: [] }],
  info: ['search_console'],
  mainHash: 'hash-of-the-raw-html',
  mainWords: 380,
  dateModified: '2026-12-01',
};

beforeEach(async () => {
  writes = [];
  audits = [
    {
      id: 'au1',
      brand_id: 'b1',
      url: 'https://acme.com/pricing?utm=x',
      final_url: 'https://acme.com/pricing',
      status: 'completed',
      google_eligibility: STORED,
    },
    { id: 'au2', brand_id: 'b1', url: 'https://acme.com/x', status: 'running' },
  ];
  recheck.mockReset().mockResolvedValue(NOW_FIXED);
  assertBrandAccess.mockReset().mockResolvedValue({ orgId: 'org-1' });
  await startApp();
});
afterEach(() => new Promise((resolve) => server.close(resolve)));

const post = (id) => fetch(`${baseUrl}/${id}/google-eligibility/recheck`, { method: 'POST' });

describe('POST /api/audits/:id/google-eligibility/recheck', () => {
  it('reads the page again and keeps the group on the audit, with the audit’s own hash and date', async () => {
    const res = await post('au1');
    expect(res.status).toBe(200);
    const { googleEligibility } = await res.json();
    expect(recheck).toHaveBeenCalledWith('https://acme.com/pricing', STORED);
    expect(assertBrandAccess).toHaveBeenCalledWith('b1', 'u1');
    expect(googleEligibility).toEqual({
      ...NOW_FIXED,
      checkedAt: STORED.checkedAt,
      recheckedAt: NOW_FIXED.checkedAt,
      mainHash: STORED.mainHash,
      mainWords: STORED.mainWords,
      dateModified: STORED.dateModified,
    });
    expect(writes).toEqual([
      {
        table: 'site_audits',
        values: { google_eligibility: googleEligibility },
        filters: { id: 'au1', brand_id: 'b1' },
      },
    ]);
  });

  it('answers with the group it found a moment ago, with no new requests', async () => {
    audits[0].google_eligibility = { ...STORED, recheckedAt: new Date().toISOString() };
    const res = await post('au1');
    expect(res.status).toBe(200);
    expect(recheck).not.toHaveBeenCalled();
    expect(writes).toEqual([]);
  });

  it('keeps the group when the page couldn’t be read, and refuses an audit not finished or not found', async () => {
    recheck.mockResolvedValue(null);
    const unreadable = await post('au1');
    expect(unreadable.status).toBe(409);
    expect((await unreadable.json()).error).toBe('page_unreadable');
    expect(writes).toEqual([]);

    expect((await post('au2')).status).toBe(409);
    expect((await post('nope')).status).toBe(404);
  });

  it('refuses another organization’s audit', async () => {
    assertBrandAccess.mockRejectedValue(Object.assign(new Error('Forbidden'), { status: 403 }));
    expect((await post('au1')).status).toBe(403);
    expect(recheck).not.toHaveBeenCalled();
  });
});
