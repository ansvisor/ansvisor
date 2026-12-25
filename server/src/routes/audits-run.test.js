import { beforeEach, describe, expect, it, vi } from 'vitest';
import { auditContextOf } from '../lib/audit/html-context.js';

/**
 * An audit's run, from its `running` row to the monthly quota: a completed
 * audit uses one of the month's audits; a partial one, whose AI checks
 * didn't run and kept no earlier verdicts (00430), uses none.
 */

let writes;
let llm;
let nextId;
let fetchedUrls;
let knownFinalUrls;
/** A database without 00574's column yet: the completion that writes it is refused. */
let noGoogleColumn;
/** …one without 00703's agent readiness. */
let noReadinessColumn;
/** …and one without 00604's page outline. */
let noOutlineColumn;

const BRAND = '33333333-3333-3333-3333-333333333333';
const PAGE = 'https://acme.com/pricing';

/** Records every insert and update; reads come back empty. */
function query(table) {
  let op = 'select';
  let values = null;
  let one = false;
  const builder = {
    select: () => builder,
    insert: (rows) => ((op = 'insert'), (values = rows), builder),
    update: (v) => ((op = 'update'), (values = v), builder),
    eq: () => builder,
    in: () => builder,
    lt: () => builder,
    gte: () => builder,
    order: () => builder,
    limit: () => builder,
    single: () => ((one = true), builder),
    maybeSingle: () => ((one = true), builder),
    then: (resolve, reject) =>
      Promise.resolve()
        .then(() => {
          // The brand's earlier audits, for the host its site answers at.
          if (op === 'select' && table === 'site_audits' && !one) {
            return { data: knownFinalUrls.map((final_url) => ({ final_url })), error: null };
          }
          if (op === 'select') return { data: one ? null : [], error: null };
          if (op === 'update' && noOutlineColumn && 'page_outline' in values) {
            return {
              data: null,
              error: { code: 'PGRST204', message: "Could not find the 'page_outline' column" },
            };
          }
          if (op === 'update' && noReadinessColumn && 'agent_readiness' in values) {
            return {
              data: null,
              error: { code: 'PGRST204', message: "Could not find the 'agent_readiness' column" },
            };
          }
          if (op === 'update' && noGoogleColumn && 'google_eligibility' in values) {
            return {
              data: null,
              error: {
                code: 'PGRST204',
                message: "Could not find the 'google_eligibility' column",
              },
            };
          }
          writes.push({ table, op, values });
          if (op === 'update') return { data: null, error: null };
          const rows = (Array.isArray(values) ? values : [values]).map((row) => ({
            id: `audit-${(nextId += 1)}`,
            created_at: new Date().toISOString(),
            ...row,
          }));
          return { data: one ? rows[0] : rows, error: null };
        })
        .then(resolve, reject),
  };
  return builder;
}

async function loadAudits() {
  vi.resetModules();
  vi.doMock('../config/supabase.js', () => ({ default: { from: (t) => query(t) } }));
  vi.doMock('../lib/plan-guard.js', () => ({
    requireFeature: () => (req, res, next) => next(),
    enforceSiteAuditQuota: vi.fn(async () => ({ remaining: 10 })),
    getSiteAuditQuotaStatus: vi.fn(),
    getOrgIdForUser: vi.fn(),
    PlanLimitError: class PlanLimitError extends Error {},
  }));
  vi.doMock('../lib/audit/context.js', async (importOriginal) => ({
    ...(await importOriginal()),
    buildAuditContext: async (url) => (
      fetchedUrls.push(url),
      auditContextOf({
        url,
        statusCode: 200,
        robotsTxt: null,
        llmsTxt: null,
        html: '<html><head><title>Pricing</title></head><body><main><article><h1>Pricing</h1><p>Plans for small teams and large companies, billed monthly or yearly.</p><h2>Enterprise plan</h2><p>Single sign-on and a dedicated manager.</p></article></main><footer>Careers</footer></body></html>',
      })
    ),
  }));
  vi.doMock('../lib/audit/engine.js', () => ({ runSignals: async () => [] }));
  vi.doMock('../lib/audit/llm-signals.js', () => ({
    LLM_SIGNAL_KEYS: [],
    evaluateLlmSignals: async () => llm,
  }));
  vi.doMock('../lib/audit/llm-verdicts.js', () => ({ lastPageVerdicts: vi.fn() }));
  vi.doMock('../lib/audit/external-signals.js', () => ({
    evaluateBrandEntity: async () => ({ key: 'brand_entity_wikidata', status: 'na', score: null }),
  }));
  vi.doMock('../lib/audit/recommendations.js', () => ({
    brandFactsFor: () => null,
    generateRecommendations: async () => [],
  }));
  vi.doMock('../lib/logger.js', () => {
    const logger = { info: vi.fn(), warn: vi.fn(), error: vi.fn() };
    return { default: logger, logger };
  });
  return import('./audits.js');
}

/** Starts an audit of PAGE and waits for its run to mark it completed. */
async function runAudit() {
  const { createAndRunAudit } = await loadAudits();
  await createAndRunAudit(BRAND, PAGE, 'org-1');
  await vi.waitFor(() => {
    expect(writes.some((w) => w.op === 'update' && w.values.status === 'completed')).toBe(true);
  });
  // The quota is charged right after the completion update.
  await new Promise((resolve) => setTimeout(resolve, 10));
  return {
    completed: writes.find((w) => w.op === 'update' && w.values.status === 'completed').values,
    charged: writes.filter((w) => w.table === 'site_audit_usage'),
  };
}

beforeEach(() => {
  writes = [];
  nextId = 0;
  fetchedUrls = [];
  knownFinalUrls = [];
  noGoogleColumn = false;
  noOutlineColumn = false;
  noReadinessColumn = false;
});

describe('an audit run and the monthly quota', () => {
  it('uses one of the month’s audits once the audit completes', async () => {
    llm = { results: [], partial: false };
    const { completed, charged } = await runAudit();

    expect(completed.partial).toBe(false);
    expect(charged).toHaveLength(1);
    expect(charged[0].values).toMatchObject({ organization_id: 'org-1' });
  });

  it('uses none for a partial audit, whose AI checks didn’t run', async () => {
    llm = { results: [], partial: true };
    const { completed, charged } = await runAudit();

    expect(completed.partial).toBe(true);
    expect(charged).toHaveLength(0);
  });
});

describe('the address an audit fetches', () => {
  it('is the host the brand’s site answers at, from its earlier audits, not the one asked for', async () => {
    llm = { results: [], partial: false };
    knownFinalUrls = ['https://www.acme.com/about'];
    await runAudit();
    expect(fetchedUrls).toEqual(['https://www.acme.com/pricing']);
  });

  it('is the address asked for when nothing says otherwise', async () => {
    llm = { results: [], partial: false };
    await runAudit();
    expect(fetchedUrls).toEqual([PAGE]);
  });
});

describe('Google’s AI Overviews & AI Mode eligibility', () => {
  it('is kept beside the score, never in it', async () => {
    llm = { results: [], partial: false };
    const { completed } = await runAudit();
    expect(completed.google_eligibility).toMatchObject({ info: ['search_console'] });
    expect(completed.google_eligibility.checks.map((c) => c.key)).toEqual([
      'google-indexable',
      'google-snippet',
      'google-googlebot-access',
      'google-main-text',
      'google-date-consistency',
    ]);
    // No signal row of its own.
    const signalRows = writes.filter((w) => w.table === 'audit_signal_results');
    expect(signalRows.flatMap((w) => w.values).some((r) => /^google-/.test(r.signal_key))).toBe(
      false,
    );
  });

  it('leaves the audit to complete without it on a database not migrated yet', async () => {
    llm = { results: [], partial: false };
    noGoogleColumn = true;
    const { completed, charged } = await runAudit();
    expect(completed).not.toHaveProperty('google_eligibility');
    expect(completed.status).toBe('completed');
    expect(charged).toHaveLength(1);
  });
});

describe('the agent readiness level', () => {
  it('is kept beside the score, never in it', async () => {
    llm = { results: [], partial: false };
    const { completed } = await runAudit();
    expect(completed.agent_readiness).toMatchObject({ level: 1, of: 4 });
    expect(completed.agent_readiness.levels.map((l) => l.key)).toEqual([
      'reachable',
      'findable',
      'readable',
      'usable',
      'buyable',
    ]);
    // The score has the signals alone: none ran here.
    expect(completed.signals_evaluated).toBe(0);
  });

  it('leaves the audit to complete without it on a database not migrated yet', async () => {
    llm = { results: [], partial: false };
    noReadinessColumn = true;
    const { completed, charged } = await runAudit();
    expect(completed).not.toHaveProperty('agent_readiness');
    expect(completed.status).toBe('completed');
    expect(charged).toHaveLength(1);
  });
});

describe('the page’s outline, for its target prompts', () => {
  it('is kept with the audit: headings and word stems, no sentences', async () => {
    llm = { results: [], partial: false };
    const { completed } = await runAudit();
    expect(completed.page_outline.sections.map((s) => s.heading)).toEqual([
      'Pricing',
      'Enterprise plan',
    ]);
    expect(completed.page_outline.sections[1].terms).toEqual(
      expect.arrayContaining(['enterpr', 'single', 'sign']),
    );
    expect(JSON.stringify(completed.page_outline)).not.toContain('dedicated manager');
  });

  it('leaves the audit to complete without it on a database not migrated yet', async () => {
    llm = { results: [], partial: false };
    noOutlineColumn = true;
    noGoogleColumn = true;
    const { completed, charged } = await runAudit();
    expect(completed).not.toHaveProperty('page_outline');
    expect(completed).not.toHaveProperty('google_eligibility');
    expect(completed.status).toBe('completed');
    expect(charged).toHaveLength(1);
  });
});
