import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import express from 'express';

/**
 * POST /api/prompts/by-topic/:brandId: "By topic" on Prompt Suggestions, a
 * total shared among the topics, up to what the plan writes at a time.
 */

const writeTopicTotal = vi.hoisted(() => vi.fn());
vi.mock('../lib/topic-prompts-total.js', async (importOriginal) => ({
  ...(await importOriginal()),
  writeTopicTotal,
}));
/** The month's allowance (lib/prompt-writing.js): as asked, unless a test says less. */
const writePrompts = vi.hoisted(() => vi.fn());
vi.mock('../lib/prompt-writing.js', () => ({ promptWritingUsage: vi.fn(), writePrompts }));
vi.mock('../config/supabase.js', () => ({ default: { from: vi.fn() } }));
const access = vi.hoisted(() => ({
  MANAGER_ROLES: ['admin', 'manager'],
  allowRole: vi.fn(),
  assertBrandAccess: vi.fn(),
  assertRole: vi.fn(),
}));
vi.mock('../lib/access.js', () => access);
const plan = vi.hoisted(() => ({ getOrgPlan: vi.fn() }));
vi.mock('../lib/plan-guard.js', () => ({
  PlanLimitError: class extends Error {},
  enforceFeature: vi.fn(),
  getOrgPlan: plan.getOrgPlan,
  reserveAiBudget: vi.fn(),
  getImproveQuotaStatus: vi.fn(),
  requireFeature: () => (req, res, next) => next(),
  reserveRelevanceAllowance: vi.fn(),
  settleRelevanceUsage: vi.fn(),
}));

const { default: router } = await import('./prompts.js');

const TOPIC = '6f1c2b8e-3a4d-4e5f-8a9b-0c1d2e3f4a5b';
const brand = { id: 'b1', name: 'Acme' };
let server;
let baseUrl;

beforeEach(async () => {
  vi.clearAllMocks();
  access.assertBrandAccess.mockResolvedValue({ brand, orgId: 'o1' });
  access.assertRole.mockResolvedValue(undefined);
  plan.getOrgPlan.mockResolvedValue({ limits: { maxPrompts: 250 } });
  writePrompts.mockImplementation(async (ask, write) => (await write(ask.prompts)).value);
  writeTopicTotal.mockResolvedValue([{ topicId: TOPIC, topic: 'Tea', prompts: [], stages: [] }]);
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    req.user = { id: 'u1' };
    req.log = { info: vi.fn(), warn: vi.fn(), error: vi.fn() };
    next();
  });
  app.use('/api/prompts', router);
  await new Promise((resolve) => {
    server = app.listen(0, '127.0.0.1', resolve);
  });
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

afterEach(() => new Promise((resolve) => server.close(resolve)));

const post = async (body) => {
  const res = await fetch(`${baseUrl}/api/prompts/by-topic/b1`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  return { status: res.status, body: await res.json() };
};

describe('POST /prompts/by-topic/:brandId', () => {
  it('writes the total for the brand and its organization', async () => {
    const res = await post({ topicIds: [TOPIC], total: 100 });
    expect(res).toMatchObject({ status: 200, body: { topicPrompts: [{ topicId: TOPIC }] } });
    expect(writeTopicTotal).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        brand,
        orgId: 'o1',
        topicIds: [TOPIC],
        total: 100,
        stage: 'balanced',
      }),
    );
  });

  it('writes what is left of the month, and counts the prompts written', async () => {
    let counted;
    writePrompts.mockImplementation(async (ask, write) => {
      const { value, written } = await write(40);
      counted = { ...ask, written };
      return value;
    });
    writeTopicTotal.mockResolvedValue([
      { topicId: TOPIC, topic: 'Tea', prompts: ['a', 'b', 'c'], stages: [] },
    ]);
    expect((await post({ topicIds: [TOPIC], total: 100 })).status).toBe(200);
    expect(writeTopicTotal.mock.calls[0][0].total).toBe(40);
    expect(counted).toEqual({
      orgId: 'o1',
      brandId: 'b1',
      source: 'topics',
      prompts: 100,
      written: 3,
    });
  });

  it('says why nothing is written once the month is used, or staff have it off', async () => {
    for (const code of ['writing_limit', 'writing_off']) {
      writePrompts.mockRejectedValue(Object.assign(new Error('no'), { status: 403, code }));
      expect(await post({ topicIds: [TOPIC], total: 25 })).toMatchObject({
        status: 403,
        body: { code },
      });
    }
    expect(writeTopicTotal).not.toHaveBeenCalled();
  });

  it('refuses more than the plan writes at a time', async () => {
    expect(await post({ topicIds: [TOPIC], total: 250 })).toMatchObject({
      status: 403,
      body: { code: 'count_over_plan' },
    });
    plan.getOrgPlan.mockResolvedValue({ trial: true, limits: { maxPrompts: 250 } });
    expect((await post({ topicIds: [TOPIC], total: 100 })).status).toBe(403);
    expect(writeTopicTotal).not.toHaveBeenCalled();
  });

  it('refuses another number, no topic, and a person who can’t manage the brand', async () => {
    expect((await post({ topicIds: [TOPIC], total: 30 })).status).toBe(400);
    expect((await post({ topicIds: [], total: 25 })).status).toBe(400);
    access.assertRole.mockRejectedValue(Object.assign(new Error('no'), { status: 403 }));
    expect((await post({ topicIds: [TOPIC], total: 25 })).status).toBe(403);
    access.assertBrandAccess.mockRejectedValue(Object.assign(new Error('no'), { status: 404 }));
    expect((await post({ topicIds: [TOPIC], total: 25 })).status).toBe(404);
    expect(writeTopicTotal).not.toHaveBeenCalled();
  });
});
