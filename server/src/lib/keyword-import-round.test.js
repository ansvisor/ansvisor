import { beforeEach, describe, expect, it, vi } from 'vitest';

/** How a round of a keyword list ends when its calls fail (writeRound). */

const updates = [];

vi.mock('../config/supabase.js', () => {
  const query = (table) => {
    const single = { data: { name: 'Acme', description: '', language: 'en' }, error: null };
    const q = new Proxy(
      {},
      {
        get: (_, method) => {
          if (method === 'then') return (done) => done({ data: [], error: null });
          if (method === 'single' || method === 'maybeSingle') return async () => single;
          return (fields) => {
            if (method === 'update') updates.push({ table, fields });
            return q;
          };
        },
      },
    );
    return q;
  };
  return { default: { from: query } };
});
const reserveAiBudget = vi.fn();
vi.mock('./plan-guard.js', () => ({ reserveAiBudget, getOrgPlan: vi.fn() }));
const generateObject = vi.fn();
vi.mock('ai', async (original) => ({ ...(await original()), generateObject }));
vi.mock('./ai-provider.js', () => ({ resolveModel: (id) => id }));
vi.mock('./logger.js', () => ({ logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn() } }));

const { writeRound } = await import('./keyword-import-job.js');

const imp = { id: 'imp1', brand_id: 'b1', organization_id: 'o1', prompts_per_group: 3 };
const groups = Array.from({ length: 10 }, (_, i) => ({
  id: `g${i}`,
  key: `k${i}`,
  label: `Group ${i}`,
  stage: null,
  topic_id: null,
  topic_name: `Topic ${i}`,
  keywords: [{ text: `keyword ${i}`, volume: null }],
}));
const end = () => updates.filter((u) => u.table === 'keyword_imports').at(-1).fields;
const hold = { charge: vi.fn(), release: vi.fn() };

describe('writeRound', () => {
  beforeEach(() => {
    updates.length = 0;
    reserveAiBudget.mockReset();
    generateObject.mockReset().mockResolvedValue({ object: { groups: [] }, usage: {} });
  });

  it('says it failed when no call got through', async () => {
    reserveAiBudget.mockRejectedValue(new Error('violates check constraint'));
    await writeRound(imp, { groups });
    expect(end()).toMatchObject({ status: 'ready', stop_reason: 'failed', work_started_at: null });
  });

  it('ends as done when some calls got through', async () => {
    reserveAiBudget.mockRejectedValueOnce(new Error('blip')).mockResolvedValue(hold);
    await writeRound(imp, { groups });
    expect(reserveAiBudget.mock.calls.length).toBeGreaterThan(1);
    expect(end()).toMatchObject({ status: 'ready', stop_reason: null });
  });

  it('says the AI budget ended when that is why', async () => {
    reserveAiBudget.mockRejectedValue(Object.assign(new Error('spent'), { status: 429 }));
    await writeRound(imp, { groups });
    expect(end()).toMatchObject({ stop_reason: 'ai_limit' });
  });
});
