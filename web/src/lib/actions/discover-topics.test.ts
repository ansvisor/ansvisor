// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * "Discover new areas" on Prompts › Suggestions, on the server: "Get prompt
 * ideas" writes five for the idea and saves nothing, marking a store's
 * buying questions; "Add topic and N prompts" adds the topic and its
 * prompts together or neither, and only for an open idea of the brand.
 */

type Row = Record<string, unknown>;

const db = vi.hoisted(() => ({
  tables: {} as Record<string, Row[]>,
  deletes: [] as { table: string; filters: [string, unknown][] }[],
  manager: true,
}));

/** A query over one table's rows: the filters this file uses, then its rows or the first. */
function query(table: string) {
  let rows = [...(db.tables[table] ?? [])];
  const filters: [string, unknown][] = [];
  let deleting = false;
  // A filter on a joined table's column (prompt_sets.brand_id) reads the row's own.
  const col = (name: string) => name.split('.').pop()!;
  const q = {
    select: () => q,
    delete: () => {
      deleting = true;
      return q;
    },
    eq: (name: string, value: unknown) => {
      filters.push([name, value]);
      rows = rows.filter((row) => row[col(name)] === value);
      return q;
    },
    limit: () => q,
    maybeSingle: async () => ({ data: rows[0] ?? null, error: null }),
    then: (resolve: (value: unknown) => unknown, reject?: (reason: unknown) => unknown) => {
      if (deleting) db.deletes.push({ table, filters });
      return Promise.resolve({ data: deleting ? null : rows, error: null }).then(resolve, reject);
    },
  };
  return q;
}

vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({
    auth: { getSession: async () => ({ data: { session: { access_token: 'token' } } }) },
    from: (table: string) => query(table),
  }),
}));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
const fns = vi.hoisted(() => ({
  assertWritable: vi.fn(async () => {}),
  createTopic: vi.fn(),
  addTopicPrompts: vi.fn(),
}));
vi.mock('@/lib/subscription-guard', () => ({ assertWritable: fns.assertWritable }));
vi.mock('@/lib/session-role', () => ({ isManager: async () => db.manager }));
vi.mock('@/lib/actions/topic', () => ({ createTopic: fns.createTopic }));
vi.mock('@/lib/actions/prompt', () => ({ addTopicPrompts: fns.addTopicPrompts }));

const { addIdeaWithPrompts, writeIdeaPrompts } = await import('./discover-topics');

const fetchMock = vi.fn();
vi.stubGlobal('fetch', fetchMock);

const fivePrompts = [
  'best school uniform brands for primary school',
  'where to buy affordable school uniforms online',
  'what to look for in a school uniform',
  'stain resistant school shirt recommendations',
  'which size school uniform should i choose',
];

beforeEach(() => {
  vi.clearAllMocks();
  db.manager = true;
  db.deletes = [];
  db.tables = {
    brands: [
      {
        id: 'b1',
        name: 'Little Steps',
        industry: 'Kids clothing',
        description: 'A kids clothing store',
        language: 'en',
        site_type: 'ecommerce',
      },
    ],
    topic_suggestions: [
      { id: 's1', brand_id: 'b1', name: 'School  uniforms ', status: 'new' },
      { id: 's2', brand_id: 'b1', name: 'Pyjamas', status: 'dismissed' },
      { id: 's3', brand_id: 'b2', name: 'Raincoats', status: 'new' },
    ],
    topics: [],
    prompts: [{ text: 'What to look for in a  school uniform', brand_id: 'b1' }],
  };
  fetchMock.mockResolvedValue(
    new Response(
      JSON.stringify({
        topicPrompts: [{ topic: 'School uniforms', prompts: fivePrompts, buying: [1, 3] }],
      }),
    ),
  );
  fns.createTopic.mockResolvedValue({ id: 'topic-new', name: 'School uniforms' });
  fns.addTopicPrompts.mockResolvedValue({
    ok: true,
    code: 'ok',
    added: [{ id: 'p1', text: fivePrompts[0] }],
    waiting: [{ id: 'p2', text: fivePrompts[1] }],
    skipped: [],
    analysisStarted: true,
  });
});

describe('writeIdeaPrompts', () => {
  it("writes the idea's prompts, marks a store's buying ones, and saves nothing", async () => {
    const result = await writeIdeaPrompts('b1', 's1');

    expect(fns.assertWritable).toHaveBeenCalledWith({ brandId: 'b1' });
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toMatch(/\/api\/prompts\/from-topics$/);
    expect(JSON.parse(init.body)).toMatchObject({
      brandName: 'Little Steps',
      topics: ['School uniforms'],
      siteType: 'ecommerce',
    });
    // The one the brand tracks already is left out.
    expect(result).toEqual({
      ok: true,
      prompts: [
        { text: fivePrompts[0], buying: false },
        { text: fivePrompts[1], buying: true },
        { text: fivePrompts[3], buying: true },
        { text: fivePrompts[4], buying: false },
      ],
    });
    expect(fns.createTopic).not.toHaveBeenCalled();
    expect(fns.addTopicPrompts).not.toHaveBeenCalled();
  });

  it('sends no site type for another kind of site', async () => {
    db.tables.brands[0].site_type = 'b2b';
    await writeIdeaPrompts('b1', 's1');
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).not.toHaveProperty('siteType');
  });

  it("refuses an idea that is decided or another brand's, and a member", async () => {
    expect(await writeIdeaPrompts('b1', 's2')).toEqual({ ok: false, error: 'gone' });
    expect(await writeIdeaPrompts('b1', 's3')).toEqual({ ok: false, error: 'gone' });
    db.manager = false;
    expect(await writeIdeaPrompts('b1', 's1')).toEqual({ ok: false, error: 'forbidden' });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('says so when the generator fails', async () => {
    fetchMock.mockResolvedValue(new Response('{}', { status: 500 }));
    expect(await writeIdeaPrompts('b1', 's1')).toEqual({ ok: false, error: 'failed' });
  });
});

describe('addIdeaWithPrompts', () => {
  it('adds the topic and the ticked prompts, then marks the idea added', async () => {
    const result = await addIdeaWithPrompts('b1', 's1', [
      ` ${fivePrompts[0]} `,
      fivePrompts[1],
      fivePrompts[1].toUpperCase(),
      '  ',
    ]);

    expect(result).toEqual({
      ok: true,
      topic: { id: 'topic-new', name: 'School uniforms' },
      added: 1,
      waiting: 1,
    });
    expect(fns.assertWritable).toHaveBeenCalledWith({ brandId: 'b1' });
    expect(fns.createTopic).toHaveBeenCalledWith('b1', 'School uniforms');
    expect(fns.addTopicPrompts).toHaveBeenCalledWith(
      'b1',
      'topic-new',
      fivePrompts.slice(0, 2),
      undefined,
      { source: 'topic' },
    );
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toMatch(/\/api\/topics\/suggestions\/s1\/accept$/);
    expect(JSON.parse(init.body)).toEqual({ topicId: 'topic-new' });
    expect(db.deletes).toEqual([]);
  });

  it('puts the prompts under the active topic of that name, made earlier', async () => {
    db.tables.topics = [
      { id: 'topic-old', name: 'school uniforms', brand_id: 'b1', is_active: true },
    ];
    const result = await addIdeaWithPrompts('b1', 's1', [fivePrompts[0]]);

    expect(result).toMatchObject({ ok: true, topic: { id: 'topic-old' } });
    expect(fns.createTopic).not.toHaveBeenCalled();
    expect(fns.addTopicPrompts).toHaveBeenCalledWith(
      'b1',
      'topic-old',
      [fivePrompts[0]],
      undefined,
      { source: 'topic' },
    );
  });

  it('takes the topic back when the prompts are not added: both or neither', async () => {
    fns.addTopicPrompts.mockResolvedValue({
      ok: false,
      reason: 'failed',
      message: 'The prompts couldn’t be added. Try again.',
    });
    const result = await addIdeaWithPrompts('b1', 's1', [fivePrompts[0]]);

    expect(result).toEqual({
      ok: false,
      error: 'failed',
      message: 'The prompts couldn’t be added. Try again.',
    });
    expect(db.deletes).toEqual([
      {
        table: 'topics',
        filters: [
          ['id', 'topic-new'],
          ['brand_id', 'b1'],
        ],
      },
    ]);
    // The idea stays open: no accept call.
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('takes the topic back when every prompt was skipped, and keeps an earlier topic', async () => {
    fns.addTopicPrompts.mockResolvedValue({
      ok: true,
      code: 'partial',
      added: [],
      skipped: [{ text: fivePrompts[0], reason: 'duplicate' }],
      analysisStarted: false,
    });
    expect(await addIdeaWithPrompts('b1', 's1', [fivePrompts[0]])).toEqual({
      ok: false,
      error: 'none',
    });
    expect(db.deletes).toHaveLength(1);

    db.deletes = [];
    db.tables.topics = [
      { id: 'topic-old', name: 'School uniforms', brand_id: 'b1', is_active: true },
    ];
    await addIdeaWithPrompts('b1', 's1', [fivePrompts[0]]);
    expect(db.deletes).toEqual([]);
  });

  it("refuses no prompts, a decided or another brand's idea, and a member", async () => {
    expect(await addIdeaWithPrompts('b1', 's1', ['  '])).toEqual({ ok: false, error: 'none' });
    expect(await addIdeaWithPrompts('b1', 's2', [fivePrompts[0]])).toEqual({
      ok: false,
      error: 'gone',
    });
    expect(await addIdeaWithPrompts('b1', 's3', [fivePrompts[0]])).toEqual({
      ok: false,
      error: 'gone',
    });
    db.manager = false;
    expect(await addIdeaWithPrompts('b1', 's1', [fivePrompts[0]])).toEqual({
      ok: false,
      error: 'forbidden',
    });
    expect(fns.createTopic).not.toHaveBeenCalled();
  });
});
