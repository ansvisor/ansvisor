import { beforeEach, describe, expect, it, vi } from 'vitest';

/** Content › Plan's bulk Create: the rows queued, and their drafts made after the answer. */

const BRAND = '33333333-3333-3333-3333-333333333333';
const O1 = '11111111-1111-1111-1111-111111111111';
const O2 = '22222222-2222-2222-2222-222222222222';

const h = vi.hoisted(() => ({
  later: [] as (() => Promise<void>)[],
  assertWritable: vi.fn(),
  insertDraft: vi.fn(),
  request: vi.fn(),
  deleted: [] as string[],
}));
vi.mock('next/server', () => ({ after: (task: () => Promise<void>) => h.later.push(task) }));
vi.mock('next-intl/server', () => ({ getTranslations: async () => (key: string) => key }));
vi.mock('@/lib/subscription-guard', () => ({ assertWritable: h.assertWritable }));
vi.mock('@/lib/content/server-dom', () => ({ withContentDom: async () => {} }));
vi.mock('@/lib/content/draft-writes', () => ({ insertDraft: h.insertDraft }));
vi.mock('@/lib/content/agent-write', () => ({
  agentWriteRequest: h.request,
  describeRule: vi.fn(),
}));
vi.mock('@/lib/supabase/client', () => ({ createClient: vi.fn() }));
vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({
    auth: {
      getUser: async () => ({ data: { user: { id: 'u1' } } }),
      getSession: async () => ({ data: { session: { access_token: 'token' } } }),
    },
    from: (table: string) => {
      let deleting = false;
      const chain = {
        select: () => chain,
        delete: () => ((deleting = true), chain),
        eq: (_: string, value: string) => {
          if (deleting) h.deleted.push(value);
          return chain;
        },
        in: () => chain,
        single: async () => ({
          data: { language: 'tr', site_type: 'b2b', industry: null, shopping_mode_enabled: false },
          error: null,
        }),
        then: (resolve: (r: unknown) => void) =>
          resolve({
            data:
              table === 'content_opportunities'
                ? [O1, O2].map((id) => ({
                    id,
                    title: `Page ${id[0]}`,
                    brief: null,
                    source_data: {},
                  }))
                : null,
            error: null,
          }),
      };
      return chain;
    },
  }),
}));

const { queuePlanDrafts } = await import('./content-draft-queue');

let posts: { path: string; body: Record<string, unknown> }[];
let answers: Record<string, (body: Record<string, unknown>) => { status?: number; json: unknown }>;
const readyIds = (body: Record<string, unknown>) =>
  (body.items as { id: string }[]).map((item) => item.id);

beforeEach(() => {
  h.later.length = 0;
  h.deleted.length = 0;
  h.assertWritable.mockReset();
  h.insertDraft
    .mockReset()
    .mockImplementation(async (_s, _b, _u, start) => `draft-${start.source.id[0]}`);
  h.request.mockReset().mockResolvedValue({ sources: {}, rules: [], textRules: [], locked: [] });
  posts = [];
  answers = {
    '': (body) => ({
      json: {
        items: (body.opportunityIds as string[]).map((id) => ({
          id: `q${id[0]}`,
          opportunityId: id,
        })),
      },
    }),
    '/ready': (body) => ({ json: { taken: readyIds(body) } }),
  };
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    const path = url.split('/content-drafts/queue')[1];
    const body = JSON.parse(init.body as string);
    posts.push({ path, body });
    const { status = 200, json } = answers[path](body);
    return new Response(JSON.stringify(json), { status });
  });
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
const runLater = async () => {
  for (const task of h.later.splice(0)) await task();
};

describe('queuePlanDrafts', () => {
  it('answers once they are queued, and makes the drafts after', async () => {
    expect(await queuePlanDrafts(BRAND, [O2, O1])).toEqual({ queued: 2 });
    expect(h.assertWritable).toHaveBeenCalledWith({ brandId: BRAND });
    expect(posts).toEqual([{ path: '', body: { brandId: BRAND, opportunityIds: [O2, O1] } }]);
    expect(h.insertDraft).not.toHaveBeenCalled();

    await runLater();
    expect(h.insertDraft.mock.calls.map((call) => call[3])).toMatchObject([
      { method: 'create', title: 'Page 2', source: { kind: 'opportunity', id: O2 } },
      { method: 'create', title: 'Page 1', source: { kind: 'opportunity', id: O1 } },
    ]);
    expect(h.request.mock.calls[0][0]).toMatchObject({ method: 'create', language: 'tr' });
    const ready = posts.filter((p) => p.path === '/ready').map((p) => p.body.items);
    expect(ready).toContainEqual([
      { id: 'q2', draftId: 'draft-2', input: expect.objectContaining({ buildBrief: true }) },
    ]);
    expect(ready).toHaveLength(2);
    expect(h.deleted).toEqual([]);
  });

  it('makes nothing for rows that are in the queue already', async () => {
    answers[''] = () => ({ json: { items: [] } });
    expect(await queuePlanDrafts(BRAND, [O1])).toEqual({ queued: 0 });
    expect(h.later).toHaveLength(0);
  });

  it('goes on past one that can’t be made, and says it failed', async () => {
    h.request.mockRejectedValueOnce(new Error('sources'));
    await queuePlanDrafts(BRAND, [O1, O2]);
    await runLater();
    const ready = posts.filter((p) => p.path === '/ready').map((p) => p.body.items);
    expect(ready).toContainEqual([{ id: 'q1', failed: true }]);
    expect(ready).toContainEqual([expect.objectContaining({ id: 'q2', draftId: 'draft-2' })]);
    expect(h.deleted).toEqual(['draft-1']);
  });

  it('deletes the draft of one cancelled while it was made', async () => {
    answers['/ready'] = () => ({ json: { taken: [] } });
    await queuePlanDrafts(BRAND, [O1]);
    await runLater();
    expect(h.deleted).toEqual(['draft-1']);
  });

  it('refuses a read-only workspace, other roles and what isn’t a row', async () => {
    h.assertWritable.mockRejectedValueOnce(new Error('read_only'));
    await expect(queuePlanDrafts(BRAND, [O1])).rejects.toThrow('read_only');
    expect(await queuePlanDrafts(BRAND, ['x'])).toEqual({ error: 'failed' });
    expect(posts).toEqual([]);
    answers[''] = () => ({ status: 403, json: {} });
    expect(await queuePlanDrafts(BRAND, [O1])).toEqual({ error: 'forbidden' });
  });
});
