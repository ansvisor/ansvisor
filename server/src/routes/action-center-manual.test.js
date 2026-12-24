import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import express from 'express';

/**
 * POST /api/action-center/actions, New action from the Actions list: the
 * brand's organization, Admins and Managers only; 201 created, 200 for the
 * same key again, 400 for a body that isn't one. The action itself is
 * tested in from-manual.test.js.
 */

const assertBrandAccess = vi.fn();
const assertRole = vi.fn();
const createManualAction = vi.fn();

let server;
let baseUrl;

async function startApp() {
  vi.resetModules();
  vi.doMock('../config/supabase.js', () => ({ default: {} }));
  vi.doMock('../lib/access.js', () => ({
    MANAGER_ROLES: ['admin', 'manager'],
    assertBrandAccess,
    assertRole,
  }));
  vi.doMock('../lib/action-center/priority-data.js', () => ({
    rescoreActionsForSignal: vi.fn(),
    priorityOnCreate: vi.fn(),
  }));
  vi.doMock('../lib/plan-guard.js', () => ({
    PlanLimitError: class extends Error {},
    requireFeature: () => (_req, _res, next) => next(),
  }));
  vi.doMock('../lib/action-center/task-writer/index.js', () => ({
    TaskWriterError: class extends Error {},
    isTaskWriterEnabled: () => false,
    writeTasksForAction: vi.fn(),
  }));
  vi.doMock('../lib/action-center/from-manual.js', async (importOriginal) => ({
    ...(await importOriginal()),
    createManualAction,
  }));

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

const BRAND = '33333333-3333-3333-3333-333333333333';
const body = {
  brandId: BRAND,
  title: 'Publish the agency pricing comparison page',
  category: 'growth',
  priority: 'medium',
  idempotencyKey: 'manual-key-0001',
};
const post = (b) =>
  fetch(`${baseUrl}/actions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(b),
  });

beforeEach(async () => {
  assertBrandAccess.mockReset().mockResolvedValue({});
  assertRole.mockReset().mockResolvedValue(undefined);
  createManualAction.mockReset().mockResolvedValue({
    actionId: 'act-new',
    actionNo: 97,
    brandNo: 12,
    created: true,
  });
  await startApp();
});

afterEach(async () => {
  await new Promise((resolve) => server.close(resolve));
});

describe('POST /api/action-center/actions', () => {
  it('adds the action for an Admin or Manager of the brand: 201, and 200 for the same key again', async () => {
    const res = await post(body);
    expect(res.status).toBe(201);
    expect(await res.json()).toMatchObject({ actionId: 'act-new', created: true });
    expect(assertBrandAccess).toHaveBeenCalledWith(BRAND, 'u1');
    expect(assertRole).toHaveBeenCalledWith(
      'u1',
      ['admin', 'manager'],
      expect.any(String),
      'daily',
    );
    expect(createManualAction).toHaveBeenCalledWith(
      BRAND,
      expect.objectContaining({ title: body.title, priority: 'medium', userId: 'u1', tasks: [] }),
    );

    createManualAction.mockResolvedValueOnce({ actionId: 'act-new', created: false });
    expect((await post(body)).status).toBe(200);
  });

  it('refuses a member, adding nothing', async () => {
    assertRole.mockRejectedValueOnce(
      Object.assign(new Error('Only admins and managers can add actions.'), { status: 403 }),
    );
    const res = await post(body);
    expect(res.status).toBe(403);
    expect((await res.json()).error).toBe('Only admins and managers can add actions.');
    expect(createManualAction).not.toHaveBeenCalled();
  });

  it('refuses another workspace’s brand', async () => {
    assertBrandAccess.mockRejectedValueOnce(
      Object.assign(new Error("This brand isn't in your workspace"), { status: 403 }),
    );
    expect((await post(body)).status).toBe(403);
    expect(createManualAction).not.toHaveBeenCalled();
  });

  it('answers 400 to a body without a title', async () => {
    const res = await post({ ...body, title: '' });
    expect(res.status).toBe(400);
    expect((await res.json()).code).toBe('invalid');
    expect(createManualAction).not.toHaveBeenCalled();
  });
});
