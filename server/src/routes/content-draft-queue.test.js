import express from 'express';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/** The Content plan's draft queue API (00763): who may read, ask and cancel. */

const queue = vi.hoisted(() => ({
  MAX_QUEUED: 50,
  queueDrafts: vi.fn(),
  setQueuedDraft: vi.fn(),
  failQueuedDraft: vi.fn(),
  cancelQueued: vi.fn(),
  readQueue: vi.fn(),
  wakeDraftQueue: vi.fn(),
}));
const access = vi.hoisted(() => ({
  MANAGER_ROLES: ['admin', 'manager'],
  assertBrandAccess: vi.fn(),
  assertRole: vi.fn(),
}));
vi.mock('../lib/content-queue.js', () => queue);
vi.mock('../lib/access.js', () => access);
vi.mock('../lib/content-writer.js', async () => {
  const { z } = await import('zod');
  return { writeDraftInput: z.object({ buildBrief: z.boolean() }) };
});
const { default: router } = await import('./content-draft-queue.js');

const id = (n) => `00000000-0000-4000-8000-00000000000${n}`;
const BRAND = id(9);
const refused = (status) => Object.assign(new Error('no'), { status });

let server;
let call;
beforeEach(async () => {
  for (const fn of [...Object.values(queue), ...Object.values(access)]) fn.mockReset?.();
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    req.user = { id: 'u' };
    req.log = { error: vi.fn() };
    next();
  });
  app.use('/', router);
  server = app.listen(0);
  await new Promise((resolve) => server.once('listening', resolve));
  call = async (path, body) => {
    const res = await fetch(`http://127.0.0.1:${server.address().port}${path}`, {
      method: body ? 'POST' : 'GET',
      headers: { 'content-type': 'application/json' },
      body: body && JSON.stringify(body),
    });
    return { status: res.status, body: await res.json() };
  };
});
afterEach(() => server.close());

describe('the draft queue’s routes', () => {
  it('reads the queue for whoever sees the brand', async () => {
    queue.readQueue.mockResolvedValue([{ id: id(1) }]);
    access.assertRole.mockRejectedValue(refused(403));
    expect(await call(`/?brandId=${BRAND}`)).toEqual({
      status: 200,
      body: { items: [{ id: id(1) }] },
    });
    access.assertBrandAccess.mockRejectedValue(refused(403));
    expect((await call(`/?brandId=${BRAND}`)).status).toBe(403);
  });

  it('takes rows in the order given, for the person asking', async () => {
    queue.queueDrafts.mockResolvedValue([{ id: id(1), opportunityId: id(3) }]);
    const opportunityIds = [id(3), id(2)];
    expect((await call('/', { brandId: BRAND, opportunityIds })).status).toBe(200);
    expect(queue.queueDrafts).toHaveBeenCalledWith({ brandId: BRAND, opportunityIds, userId: 'u' });
    for (const ids of [[], ['x'], Array(51).fill(id(1))]) {
      expect((await call('/', { brandId: BRAND, opportunityIds: ids })).status).toBe(400);
    }
  });

  it('refuses every change to those who aren’t admins or managers, and to others’ brands', async () => {
    const asks = [
      ['/', { opportunityIds: [id(1)] }],
      ['/ready', { items: [{ id: id(1), failed: true }] }],
      ['/cancel', {}],
    ];
    access.assertRole.mockRejectedValue(refused(403));
    for (const [path, body] of asks) {
      expect((await call(path, { brandId: BRAND, ...body })).status).toBe(403);
    }
    access.assertRole.mockReset();
    access.assertBrandAccess.mockRejectedValue(refused(404));
    for (const [path, body] of asks) {
      expect((await call(path, { brandId: BRAND, ...body })).status).toBe(404);
    }
    expect(queue.queueDrafts).not.toHaveBeenCalled();
    expect(queue.failQueuedDraft).not.toHaveBeenCalled();
    expect(queue.cancelQueued).not.toHaveBeenCalled();
  });

  it('hands the drafts over, answers those taken and wakes the worker', async () => {
    queue.setQueuedDraft.mockResolvedValueOnce(true).mockResolvedValueOnce(false);
    queue.failQueuedDraft.mockResolvedValue(true);
    const input = { buildBrief: true };
    const items = [
      { id: id(1), draftId: id(5), input },
      { id: id(2), draftId: id(6), input },
      { id: id(3), failed: true },
    ];
    expect((await call('/ready', { brandId: BRAND, items })).body).toEqual({
      taken: [id(1), id(3)],
    });
    expect(queue.setQueuedDraft).toHaveBeenCalledWith({
      brandId: BRAND,
      id: id(1),
      draftId: id(5),
      input,
    });
    expect(queue.wakeDraftQueue).toHaveBeenCalledTimes(1);
  });

  it('cancels one or all of them', async () => {
    queue.cancelQueued.mockResolvedValue(2);
    expect((await call('/cancel', { brandId: BRAND })).body).toEqual({ cancelled: 2 });
    await call('/cancel', { brandId: BRAND, ids: [id(1)] });
    expect(queue.cancelQueued.mock.calls).toEqual([
      [{ brandId: BRAND }],
      [{ brandId: BRAND, ids: [id(1)] }],
    ]);
  });
});
