import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import express from 'express';

/**
 * POST /api/action-center/bot-errors: "Add" on AI Traffic's Where AI bots
 * get stuck (#3834). The action itself is tested in from-bot-errors.test.js;
 * here, what the route lets through and who may call it.
 */

const assertBrandAccess = vi.fn();
const sendBotErrorToActionCenter = vi.fn();

let server;
let baseUrl;

async function startApp() {
  vi.resetModules();
  vi.doMock('../config/supabase.js', () => ({ default: {} }));
  vi.doMock('../lib/access.js', () => ({ assertBrandAccess }));
  vi.doMock('../lib/action-center/priority-data.js', () => ({ rescoreActionsForSignal: vi.fn() }));
  vi.doMock('../lib/plan-guard.js', () => ({
    PlanLimitError: class extends Error {},
    requireFeature: () => (_req, _res, next) => next(),
  }));
  vi.doMock('../lib/action-center/task-writer/index.js', () => ({
    TaskWriterError: class extends Error {},
    isTaskWriterEnabled: () => false,
    writeTasksForAction: vi.fn(),
  }));
  vi.doMock('../lib/action-center/task-send.js', () => ({
    TaskSendError: class extends Error {},
    loadTask: vi.fn(),
    sendTaskToContent: vi.fn(),
    sendTaskToWebhook: vi.fn(),
  }));
  vi.doMock('../lib/action-center/from-bot-errors.js', () => ({
    BOT_ERROR_TYPES: ['user', 'search', 'training'],
    BOT_ERROR_KINDS: ['blocked', 'missing', 'server'],
    sendBotErrorToActionCenter,
  }));
  vi.doMock('../lib/action-center/task-checks.js', () => ({ runTaskCheck: vi.fn() }));

  const { default: router } = await import('./action-center.js');
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    req.user = { id: 'u1' };
    req.log = { error: vi.fn(), info: vi.fn() };
    next();
  });
  app.use('/api/action-center', router);

  await new Promise((resolve) => {
    server = app.listen(0, resolve);
  });
  baseUrl = `http://127.0.0.1:${server.address().port}/api/action-center`;
}

// Seeded ids aren't RFC 4122 versions; the route must still take them.
const BRAND = '33333333-3333-3333-3333-333333333333';
const BODY = { brandId: BRAND, page: '/pricing', type: 'user', kind: 'blocked' };

const post = (body) =>
  fetch(`${baseUrl}/bot-errors`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });

beforeEach(async () => {
  assertBrandAccess.mockReset().mockResolvedValue({});
  sendBotErrorToActionCenter.mockReset();
  await startApp();
});

afterEach(async () => {
  await new Promise((resolve) => server.close(resolve));
});

describe('POST /api/action-center/bot-errors', () => {
  it('adds the row for a member, and says when it was already open', async () => {
    sendBotErrorToActionCenter.mockResolvedValue({ actionId: 'a1', actionNo: 7, created: true });
    const res = await post(BODY);
    expect(res.status).toBe(201);
    expect(assertBrandAccess).toHaveBeenCalledWith(BRAND, 'u1');
    expect(sendBotErrorToActionCenter).toHaveBeenCalledWith(BRAND, {
      page: '/pricing',
      type: 'user',
      kind: 'blocked',
      userId: 'u1',
    });

    sendBotErrorToActionCenter.mockResolvedValue({ actionId: 'a1', actionNo: 7, created: false });
    expect((await post(BODY)).status).toBe(200);
  });

  it("refuses a brand that isn't the caller's before anything is read", async () => {
    assertBrandAccess.mockRejectedValue(Object.assign(new Error('No access'), { status: 403 }));
    expect((await post(BODY)).status).toBe(403);
    expect(sendBotErrorToActionCenter).not.toHaveBeenCalled();
  });

  it('refuses what is no row of the list', async () => {
    for (const over of [
      { brandId: 'x' },
      { page: 'https://other.example/pricing' },
      { page: '' },
      { type: 'browser' },
      { kind: 'slow' },
    ]) {
      expect((await post({ ...BODY, ...over })).status, JSON.stringify(over)).toBe(400);
    }
    expect(assertBrandAccess).not.toHaveBeenCalled();
  });

  it('says when the row left the list', async () => {
    sendBotErrorToActionCenter.mockRejectedValue(
      Object.assign(new Error('left the list'), { status: 404 }),
    );
    expect((await post(BODY)).status).toBe(404);
  });
});
