import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextResponse } from 'next/server';

/**
 * DELETE /api/topics/{id}: a topic whose Undo window was cut short by leaving
 * Prompts › Topics or the page, sent with keepalive. Signed in, on a plan
 * that writes, it deletes the topic as the tab does (deleteTopic checks the
 * role).
 */

const state = vi.hoisted(() => ({
  user: { id: 'u1' } as { id: string } | null,
  refusal: null as Response | null,
}));
const deleteTopic = vi.hoisted(() => vi.fn<(id: string) => Promise<void>>(async () => undefined));

vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({
    auth: { getUser: async () => ({ data: { user: state.user } }) },
  }),
}));
vi.mock('@/lib/subscription-guard', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/subscription-guard')>()),
  writeRefusal: async () => state.refusal,
}));
vi.mock('@/lib/actions/topic', () => ({ deleteTopic }));

const { DELETE } = await import('./route');

const ID = '3f1c2b9e-8d4a-4c6b-9e2f-1a2b3c4d5e6f';
const call = (id: string) =>
  DELETE(new Request(`http://localhost/api/topics/${id}`, { method: 'DELETE' }), {
    params: Promise.resolve({ id }),
  });

beforeEach(() => {
  state.user = { id: 'u1' };
  state.refusal = null;
  deleteTopic.mockReset();
  deleteTopic.mockResolvedValue(undefined);
});

describe('DELETE /api/topics/{id}', () => {
  it('deletes the topic', async () => {
    const res = await call(ID);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
    expect(deleteTopic).toHaveBeenCalledExactlyOnceWith(ID);
  });

  it('refuses without a session, deleting nothing', async () => {
    state.user = null;
    expect((await call(ID)).status).toBe(401);
    expect(deleteTopic).not.toHaveBeenCalled();
  });

  it('refuses while the workspace is read-only, deleting nothing', async () => {
    state.refusal = NextResponse.json({ error: 'subscription_inactive' }, { status: 402 });
    expect((await call(ID)).status).toBe(402);
    expect(deleteTopic).not.toHaveBeenCalled();
  });

  it("answers not found for an id that isn't a topic's", async () => {
    expect((await call('not-an-id')).status).toBe(404);
    expect(deleteTopic).not.toHaveBeenCalled();
  });

  it('answers the failure when the delete is refused', async () => {
    deleteTopic.mockRejectedValueOnce(new Error('Only an admin or a manager can delete topics.'));
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => {});
    const res = await call(ID);
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ error: 'Only an admin or a manager can delete topics.' });
    quiet.mockRestore();
  });
});
