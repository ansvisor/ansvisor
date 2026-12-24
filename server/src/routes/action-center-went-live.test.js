import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * POST /api/action-center/actions/:id/went-live (Proof Engine PR 2): the
 * body checked, then lib/impact-ledger/manual.js does the rest; its refusals
 * answered with their status and code, anything else as a 500 that names
 * nothing.
 */

vi.mock('../config/supabase.js', () => ({ default: { from: vi.fn() } }));
vi.mock('../lib/access.js', () => ({ assertBrandAccess: vi.fn() }));
vi.mock('../lib/action-center/priority-data.js', () => ({ rescoreActionsForSignal: vi.fn() }));
vi.mock('../lib/plan-guard.js', () => ({
  PlanLimitError: class extends Error {},
  requireFeature: () => (_req, _res, next) => next(),
}));
vi.mock('../lib/action-center/task-writer/index.js', () => ({
  TaskWriterError: class extends Error {},
  isTaskWriterEnabled: () => false,
  writeTasksForAction: vi.fn(),
}));
vi.mock('../lib/action-center/task-send.js', () => ({
  TaskSendError: class extends Error {},
  loadTask: vi.fn(),
  sendTaskToContent: vi.fn(),
  sendTaskToWebhook: vi.fn(),
}));
const shipActionManually = vi.hoisted(() => vi.fn());
vi.mock('../lib/impact-ledger/manual.js', () => ({
  CHANGE_TYPES: ['content', 'technical', 'outreach'],
  shipActionManually,
}));

const { default: router } = await import('./action-center.js');

const ACTION_ID = '33333333-3333-3333-3333-333333333333';

async function wentLive(id, body) {
  const handle = router.stack.find(
    (layer) => layer.route?.path === '/actions/:id/went-live' && layer.route.methods.post,
  ).route.stack[0].handle;
  const res = {
    statusCode: 200,
    body: null,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(payload) {
      this.body = payload;
      return this;
    },
  };
  await handle({ params: { id }, body, user: { id: 'u1' }, log: { error: vi.fn() } }, res);
  return res;
}

beforeEach(() => shipActionManually.mockReset());

describe('POST /actions/:id/went-live', () => {
  it('marks the change live as the signed-in person', async () => {
    shipActionManually.mockResolvedValue({ id: 's1', created: true, targetPrompts: 4 });
    const res = await wentLive(ACTION_ID, {
      day: '2026-12-08',
      changeType: 'technical',
      url: 'https://acme.example/pricing',
    });
    expect(res.statusCode).toBe(200);
    expect(res.body).toEqual({ id: 's1', created: true, targetPrompts: 4 });
    expect(shipActionManually).toHaveBeenCalledWith({
      actionId: ACTION_ID,
      userId: 'u1',
      day: '2026-12-08',
      changeType: 'technical',
      url: 'https://acme.example/pricing',
    });
  });

  it('refuses a bad id or body before doing anything', async () => {
    expect((await wentLive('nope', { day: '2026-12-08', changeType: 'content' })).statusCode).toBe(
      400,
    );
    expect(
      (await wentLive(ACTION_ID, { day: 'yesterday', changeType: 'content' })).statusCode,
    ).toBe(400);
    expect((await wentLive(ACTION_ID, { day: '2026-12-08', changeType: 'other' })).statusCode).toBe(
      400,
    );
    expect(shipActionManually).not.toHaveBeenCalled();
  });

  it('answers a refusal with its status and code, and a failure as a plain 500', async () => {
    shipActionManually.mockRejectedValueOnce(
      Object.assign(new Error('A demo brand never ships.'), { status: 409, code: 'demo' }),
    );
    const refused = await wentLive(ACTION_ID, { day: '2026-12-08', changeType: 'content' });
    expect(refused.statusCode).toBe(409);
    expect(refused.body).toEqual({ error: 'A demo brand never ships.', code: 'demo' });

    shipActionManually.mockRejectedValueOnce(new Error('ship event insert failed'));
    const failed = await wentLive(ACTION_ID, { day: '2026-12-08', changeType: 'content' });
    expect(failed.statusCode).toBe(500);
    expect(failed.body).toEqual({ error: 'Failed to mark the change as live.', code: null });
  });
});
