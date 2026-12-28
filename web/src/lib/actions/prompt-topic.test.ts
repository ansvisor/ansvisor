import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * movePromptsToTopic: puts prompts under one of the brand's topics or a new
 * one. Whatever ids are sent, only the brand's own prompts and active topics
 * count, and only an Admin or a Manager can do it.
 */

const db = vi.hoisted(() => ({
  manager: true,
  prompts: [] as { id: string; topic_id: string | null; brand: string }[],
  topics: [] as { id: string; brand_id: string; name: string }[],
  writes: [] as { payload: unknown; ids: string[] }[],
  added: [] as string[],
}));
const guard = vi.hoisted(() => ({ assertWritable: vi.fn() }));

vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('@/lib/subscription-guard', () => guard);
vi.mock('@/lib/session-role', () => ({ isManager: async () => db.manager }));
vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({
    from: (table: string) =>
      table === 'topics'
        ? {
            select: () => {
              const on: Record<string, unknown> = {};
              const found = () =>
                db.topics.filter(
                  (t) =>
                    (on.id === undefined || t.id === on.id) &&
                    (on.brand_id === undefined || t.brand_id === on.brand_id),
                );
              const query = {
                eq: (column: string, value: unknown) => {
                  on[column] = value;
                  return query;
                },
                maybeSingle: async () => ({ data: found()[0] ?? null, error: null }),
                then: (done: (r: unknown) => unknown) =>
                  Promise.resolve({ data: found(), error: null }).then(done),
              };
              return query;
            },
            insert: (row: { brand_id: string; name: string }) => {
              db.added.push(row.name);
              return {
                select: () => ({
                  single: async () => ({ data: { id: 'new', ...row }, error: null }),
                }),
              };
            },
          }
        : {
            select: () => ({
              eq: (_column: string, brand: string) => ({
                in: async (_id: string, ids: string[]) => ({
                  data: db.prompts.filter((p) => p.brand === brand && ids.includes(p.id)),
                  error: null,
                }),
              }),
            }),
            update: (payload: unknown) => ({
              in: (_id: string, ids: string[]) => {
                db.writes.push({ payload, ids });
                return { select: async () => ({ data: ids.map((id) => ({ id })), error: null }) };
              },
            }),
          },
  }),
}));

const { movePromptsToTopic } = await import('./prompt-topic');

beforeEach(() => {
  vi.clearAllMocks();
  db.manager = true;
  db.prompts = [
    { id: 'p1', topic_id: 't1', brand: 'b1' },
    { id: 'p2', topic_id: 't2', brand: 'b1' },
    { id: 'p3', topic_id: null, brand: 'b1' },
    { id: 'other', topic_id: 'x1', brand: 'b2' },
  ];
  db.topics = [
    { id: 't1', brand_id: 'b1', name: 'Cars' },
    { id: 't2', brand_id: 'b1', name: 'Offices' },
    { id: 'x1', brand_id: 'b2', name: 'Theirs' },
  ];
  db.writes = [];
  db.added = [];
});

describe('movePromptsToTopic', () => {
  it('moves the prompts that are elsewhere, and keeps the name beside the id', async () => {
    const result = await movePromptsToTopic('b1', ['p1', 'p2', 'p3', 'p1'], { topicId: 't2' });
    expect(result).toEqual({ updated: 2, unchanged: 1, topic: { id: 't2', name: 'Offices' } });
    expect(db.writes).toEqual([
      { payload: { topic_id: 't2', category: 'Offices' }, ids: ['p1', 'p3'] },
    ]);
    expect(guard.assertWritable).toHaveBeenCalledWith({ brandId: 'b1' });
  });

  it("leaves another brand's prompts alone", async () => {
    await movePromptsToTopic('b1', ['p1', 'other'], { topicId: 't2' });
    expect(db.writes.flatMap((w) => w.ids)).toEqual(['p1']);
    await expect(movePromptsToTopic('b1', ['other'], { name: 'New one' })).resolves.toMatchObject({
      code: 'prompts_unavailable',
    });
    // Nothing to move: no topic is made for it.
    expect(db.added).toEqual([]);
  });

  it("refuses another brand's topic", async () => {
    await expect(movePromptsToTopic('b1', ['p1'], { topicId: 'x1' })).resolves.toMatchObject({
      code: 'not_found',
    });
    expect(db.writes).toEqual([]);
  });

  it('makes a new topic, or takes the one the brand has by that name', async () => {
    await expect(movePromptsToTopic('b1', ['p1'], { name: ' Homes ' })).resolves.toMatchObject({
      updated: 1,
      topic: { id: 'new', name: 'Homes' },
    });
    expect(db.added).toEqual(['Homes']);
    await expect(movePromptsToTopic('b1', ['p1'], { name: 'offices' })).resolves.toMatchObject({
      topic: { id: 't2', name: 'Offices' },
    });
    expect(db.added).toEqual(['Homes']);
  });

  it('refuses an empty name, an empty selection and anyone but a manager', async () => {
    await expect(movePromptsToTopic('b1', ['p1'], { name: '  ' })).resolves.toHaveProperty('error');
    await expect(movePromptsToTopic('b1', [], { topicId: 't2' })).resolves.toMatchObject({
      code: 'no_prompt',
    });
    db.manager = false;
    await expect(movePromptsToTopic('b1', ['p1'], { topicId: 't2' })).resolves.toMatchObject({
      code: 'forbidden_role',
    });
    expect(db.writes).toEqual([]);
  });
});
