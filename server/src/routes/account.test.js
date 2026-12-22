import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import express from 'express';

/**
 * Deleting the person's workspace and account (Settings › Account › Delete
 * account), only when nobody else is in the workspace.
 */

let orgId;
let members;
vi.mock('../config/supabase.js', () => ({
  default: {
    from: () => {
      let head = false;
      const chain = {
        select: (_cols, opts) => ((head = Boolean(opts?.head)), chain),
        eq: () => (head ? Promise.resolve({ count: members, error: null }) : chain),
        single: async () => ({ data: { organization_id: orgId }, error: null }),
      };
      return chain;
    },
  },
}));
const deleteWorkspace = vi.fn(async () => {});
vi.mock('../lib/workspace-delete.js', () => ({
  deleteWorkspace: (...a) => deleteWorkspace(...a),
}));

const { default: router } = await import('./account.js');

let server;
let baseUrl;

beforeEach(async () => {
  orgId = 'o1';
  members = 1;
  deleteWorkspace.mockClear();
  const app = express();
  app.use((req, _res, next) => {
    req.user = { id: 'u1' };
    req.log = { error: vi.fn() };
    next();
  });
  app.use('/api/account', router);
  await new Promise((resolve) => {
    server = app.listen(0, resolve);
  });
  baseUrl = `http://127.0.0.1:${server.address().port}/api/account`;
});

afterEach(async () => {
  await new Promise((resolve) => server.close(resolve));
});

describe('DELETE /api/account/workspace', () => {
  it('deletes the workspace and the person when they are its only person', async () => {
    const res = await fetch(`${baseUrl}/workspace`, { method: 'DELETE' });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ deleted: true });
    expect(deleteWorkspace).toHaveBeenCalledWith('o1', 'u1');
  });

  it('refuses while anyone else is in the workspace', async () => {
    members = 2;
    const res = await fetch(`${baseUrl}/workspace`, { method: 'DELETE' });
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ code: 'not_alone' });
    expect(deleteWorkspace).not.toHaveBeenCalled();
  });

  it('answers not found without a workspace', async () => {
    orgId = null;
    const res = await fetch(`${baseUrl}/workspace`, { method: 'DELETE' });
    expect(res.status).toBe(404);
    expect(deleteWorkspace).not.toHaveBeenCalled();
  });
});
