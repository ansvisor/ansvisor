import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * refuseCustomRoleWrites (00670, #3649): a write by someone who holds a
 * custom role needs one of its path's permissions; nobody else is asked.
 */

const state = vi.hoisted(() => ({
  profile: null,
  profileError: null,
  held: new Set(),
  rpcError: null,
  rpcs: [],
}));

vi.mock('../config/supabase.js', () => ({
  default: {
    from: () => {
      const query = {
        select: () => query,
        eq: () => query,
        maybeSingle: async () => ({ data: state.profile, error: state.profileError }),
      };
      return query;
    },
    rpc: async (fn, args) => {
      state.rpcs.push([fn, args]);
      if (state.rpcError) return { data: null, error: state.rpcError };
      return { data: state.held.has(args.p_permission), error: null };
    },
  },
}));

const { permissionsForWrite, refuseCustomRoleWrites, CUSTOM_ROLE_REFUSAL } =
  await import('./custom-role.js');

function call(method, path) {
  const res = {
    statusCode: 200,
    body: null,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(body) {
      this.body = body;
      return this;
    },
  };
  const next = vi.fn();
  return refuseCustomRoleWrites({ method, path, user: { id: 'u1' } }, res, next).then(() => ({
    res,
    next,
  }));
}

beforeEach(() => {
  state.profile = { custom_role_id: 'r1' };
  state.profileError = null;
  state.held = new Set(['view']);
  state.rpcError = null;
  state.rpcs = [];
});

describe('permissionsForWrite', () => {
  it('asks nothing of a read', () => {
    expect(permissionsForWrite('GET', '/prompts/x')).toBeNull();
    expect(permissionsForWrite('HEAD', '/tracking')).toBeNull();
  });

  it('leaves stopping a cost, deleting, billing and the demo brand open', () => {
    expect(permissionsForWrite('DELETE', '/tracking/job/j1')).toBeNull();
    expect(permissionsForWrite('POST', '/content-drafts/d1/stop')).toBeNull();
    expect(permissionsForWrite('DELETE', '/brands/b1')).toBeNull();
    expect(permissionsForWrite('POST', '/billing/cancel-feedback')).toBeNull();
    expect(permissionsForWrite('POST', '/demo')).toBeNull();
    expect(permissionsForWrite('POST', '/content-drafts/webflow-status')).toBeNull();
  });

  it('names the permissions of each area', () => {
    expect(permissionsForWrite('POST', '/tracking/run')).toEqual(['tracking']);
    expect(permissionsForWrite('POST', '/content-drafts/d1/publish')).toEqual(['publish']);
    expect(permissionsForWrite('POST', '/content-drafts/send')).toEqual(['publish']);
    expect(permissionsForWrite('POST', '/cms/brands/b1/webflow')).toEqual(['publish']);
    expect(permissionsForWrite('POST', '/content-drafts/d1/brief')).toEqual(['ai']);
    expect(permissionsForWrite('POST', '/content-drafts/d1/write')).toEqual(['daily']);
    expect(permissionsForWrite('POST', '/audits')).toEqual(['daily']);
    expect(permissionsForWrite('POST', '/prompts/fanout-intents')).toEqual(['ai']);
    expect(permissionsForWrite('POST', '/prompts')).toEqual(['prompts', 'ai', 'daily']);
  });

  it('asks daily of a write no rule names, so a new route is never open by its name', () => {
    expect(permissionsForWrite('POST', '/something-new')).toEqual(['daily']);
    expect(permissionsForWrite('PUT', '/integrations/google-analytics/brands/b1/property')).toEqual(
      ['daily'],
    );
  });
});

describe('refuseCustomRoleWrites', () => {
  it('asks nothing more of someone without a custom role', async () => {
    state.profile = { custom_role_id: null };
    const { next } = await call('POST', '/tracking/run');
    expect(next).toHaveBeenCalled();
    expect(state.rpcs).toEqual([]);
  });

  it("refuses a write none of whose permissions the role holds, by the database's rule", async () => {
    const { res, next } = await call('POST', '/tracking/run');
    expect(next).not.toHaveBeenCalled();
    expect(res.statusCode).toBe(403);
    expect(res.body).toEqual(CUSTOM_ROLE_REFUSAL);
    expect(state.rpcs).toEqual([['has_permission', { p_permission: 'tracking', p_user_id: 'u1' }]]);
  });

  it('lets a write through on any one of its permissions', async () => {
    state.held = new Set(['view', 'daily']);
    const { next } = await call('POST', '/prompts/p1/improve/action');
    expect(next).toHaveBeenCalled();
    const second = await call('POST', '/prompts');
    expect(second.next).toHaveBeenCalled();
  });

  it('lets a read and an open write through without reading anything', async () => {
    expect((await call('GET', '/tracking/status')).next).toHaveBeenCalled();
    expect((await call('DELETE', '/tracking/job/j1')).next).toHaveBeenCalled();
    expect(state.rpcs).toEqual([]);
  });

  it('answers 503, never goes on, when the profile or the rule cannot be read', async () => {
    state.profileError = { message: 'down' };
    const first = await call('POST', '/audits');
    expect(first.res.statusCode).toBe(503);
    expect(first.next).not.toHaveBeenCalled();
    state.profileError = null;
    state.rpcError = { message: 'down' };
    const second = await call('POST', '/audits');
    expect(second.res.statusCode).toBe(503);
    expect(second.next).not.toHaveBeenCalled();
  });
});
