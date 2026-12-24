// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * /api/scim/v2/Users (#3483 part 6): the token decides the workspace, adding
 * someone asks for the plan, and the list's filter and paging are read
 * safely before anything is looked up.
 */

const ctx = { organizationId: 'org-1', tokenId: 'tok', domains: ['acme.example'] };
const auth = vi.hoisted(() => ({ calls: [] as string[] }));
const users = vi.hoisted(() => ({ listUsers: vi.fn(), createUser: vi.fn() }));

vi.mock('@/lib/scim/auth', () => ({
  authenticateScim: async (_req: Request, access: string) => (auth.calls.push(access), ctx),
}));
vi.mock('@/lib/scim/users', () => users);

const { GET, POST } = await import('./route');

beforeEach(() => {
  auth.calls = [];
  users.listUsers.mockReset().mockResolvedValue(new Response('{}'));
  users.createUser.mockReset().mockResolvedValue(new Response('{}', { status: 201 }));
});

const get = (query: string) =>
  GET(new Request(`https://app.example.com/api/scim/v2/Users${query}`));

describe('/api/scim/v2/Users', () => {
  it('lists with the filter and paging, clamped', async () => {
    await get('?filter=userName%20eq%20%22ada%40acme.example%22&startIndex=0&count=5000');
    expect(auth.calls).toEqual(['read']);
    expect(users.listUsers).toHaveBeenCalledWith(
      ctx,
      'https://app.example.com/api/scim/v2',
      { attribute: 'userName', value: 'ada@acme.example' },
      1,
      200,
    );
    await get('');
    expect(users.listUsers).toHaveBeenLastCalledWith(ctx, expect.any(String), null, 1, 100);
  });

  it('refuses a filter it can’t answer, reading nothing', async () => {
    const res = await get('?filter=userName%20co%20%22a%22');
    expect(res.status).toBe(400);
    expect(JSON.parse(await res.text())).toMatchObject({ scimType: 'invalidFilter' });
    expect(users.listUsers).not.toHaveBeenCalled();
  });

  it('adds with the plan’s access, and refuses a body that isn’t a JSON object', async () => {
    const post = (body: string) =>
      POST(new Request('https://app.example.com/api/scim/v2/Users', { method: 'POST', body }));
    expect((await post('{"userName":"ada@acme.example"}')).status).toBe(201);
    expect(auth.calls).toEqual(['give']);
    expect((await post('[1]')).status).toBe(400);
    expect((await post('not json')).status).toBe(400);
    expect(users.createUser).toHaveBeenCalledTimes(1);
  });
});
