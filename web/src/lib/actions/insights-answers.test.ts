// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';

/** The answers behind an Insights card: window, filters, paging and scoping. */

let tables: Record<string, { data: unknown; error: { message: string } | null }>;
let queries: { table: string; calls: unknown[][] }[];
let rpcCalls: { name: string; args: Record<string, unknown> }[];
let rpcResult: { data: unknown; error: { message: string } | null };
/** prompt_results_superseded's answer: the answers a later one replaced on their day. */
let replacedResult: { data: unknown; error: { message: string } | null };
/** The answers of a read narrowed to some prompts (a funnel stage's), by those prompts. */
let answersOf: ((promptIds: string[]) => unknown[]) | null;

function fakeQuery(table: string) {
  const query = { table, calls: [] as unknown[][] };
  queries.push(query);
  const builder: Record<string, unknown> = {};
  for (const method of [
    'select',
    'eq',
    'neq',
    'gt',
    'gte',
    'lt',
    'lte',
    'in',
    'contains',
    'or',
    'order',
    'limit',
    'range',
  ]) {
    builder[method] = (...args: unknown[]) => {
      query.calls.push([method, ...args]);
      return builder;
    };
  }
  builder.maybeSingle = async () => tables[table];
  builder.then = (resolve: (v: unknown) => unknown) => {
    const ids = query.calls.find((c) => c[0] === 'in' && c[1] === 'prompt_id')?.[2];
    return resolve(
      answersOf && Array.isArray(ids)
        ? { data: answersOf(ids as string[]), error: null }
        : tables[table],
    );
  };
  return builder;
}

vi.mock('@/lib/supabase/scoped', () => ({
  dbClient: async () => ({
    from: (table: string) => fakeQuery(table),
    rpc: async (name: string, args: Record<string, unknown>) => {
      rpcCalls.push({ name, args });
      return name === 'prompt_results_superseded' ? replacedResult : rpcResult;
    },
  }),
}));

const { getInsightsAnswers } = await import('./insights-answers');

const row = (over: Record<string, unknown> = {}) => ({
  id: 'r1',
  prompt_id: 'p1',
  platform: 'chatgpt',
  model_used: 'gpt-5',
  region: 'US',
  created_at: '2026-11-20T10:00:00.000Z',
  response: 'For coffee, Acme Coffee is a solid pick with fair prices.',
  citations: [{ url: 'https://acme.example/a' }, { url: 'https://other.example' }],
  mention_count: 2,
  mention_position: 1,
  citation_count: 1,
  prompts: { text: 'best coffee brand' },
  ...over,
});

const calls = (table: string) => queries.find((q) => q.table === table)?.calls ?? [];
const call = (table: string, method: string) =>
  calls(table)
    .filter((c) => c[0] === method)
    .map((c) => c.slice(1));

beforeEach(() => {
  queries = [];
  rpcCalls = [];
  rpcResult = { data: [], error: null };
  replacedResult = { data: [], error: null };
  answersOf = null;
  tables = {
    brands: {
      data: { id: 'b1', name: 'Acme Coffee', brand_domains: [{ domain: 'acme.example' }] },
      error: null,
    },
    prompt_results: { data: [row()], error: null },
  };
});

describe('getInsightsAnswers', () => {
  it("reads the card's whole-day window and filters, newest first", async () => {
    const page = await getInsightsAnswers('b1', 'visibility', {
      model: 'gpt-5, gpt-5-mini',
      region: 'US',
      days: { dayFrom: '2026-11-01', dayTo: '2026-11-28' },
    });
    expect(call('prompt_results', 'eq')).toEqual([
      ['brand_id', 'b1'],
      ['region', 'US'],
    ]);
    expect(call('prompt_results', 'neq')).toEqual([['platform', 'chatgpt-shopping']]);
    expect(call('prompt_results', 'in')).toEqual([['model_used', ['gpt-5', 'gpt-5-mini']]]);
    // Whole UTC days: from the first midnight to before the one after the last day.
    expect(call('prompt_results', 'gte')).toEqual([['created_at', '2026-11-01T00:00:00.000Z']]);
    expect(call('prompt_results', 'lt')).toEqual([['created_at', '2026-11-29T00:00:00.000Z']]);
    expect(call('prompt_results', 'gt')).toEqual([]);
    expect(call('prompt_results', 'order')).toEqual([
      ['created_at', { ascending: false }],
      ['id', { ascending: false }],
    ]);
    // No count: an exact one over a big topic's All time ran past the timeout.
    expect(call('prompt_results', 'select')[0]).toHaveLength(1);
    expect(page.nextCursor).toBeNull();
    expect(page.answers[0]).toMatchObject({
      id: 'r1',
      promptText: 'best coffee brand',
      status: 'mentioned',
      position: 1,
      sources: 2,
      ownSources: 1,
    });
    expect(page.answers[0].excerpt).toContain('Acme Coffee');
  });

  it('reads a date range inclusive and a topic through the prompt', async () => {
    await getInsightsAnswers('b1', 'visibility', {
      dateFrom: '2026-11-27T09:00:00.000Z',
      dateTo: '2026-11-28T09:00:00.000Z',
      topicId: 't1',
    });
    expect(call('prompt_results', 'gte')).toEqual([['created_at', '2026-11-27T09:00:00.000Z']]);
    expect(call('prompt_results', 'lte')).toEqual([['created_at', '2026-11-28T09:00:00.000Z']]);
    expect(call('prompt_results', 'eq')).toContainEqual(['prompts.topic_id', 't1']);
    expect(String(call('prompt_results', 'select')[0][0])).toContain(
      'prompts!inner(text, topic_id)',
    );
  });

  it('reads one model with eq and All time with no bounds', async () => {
    await getInsightsAnswers('b1', 'visibility', { model: 'gpt-5', days: {} });
    expect(call('prompt_results', 'eq')).toContainEqual(['model_used', 'gpt-5']);
    expect(call('prompt_results', 'gte')).toEqual([]);
    expect(call('prompt_results', 'lt')).toEqual([]);
  });

  it('lists only the answers naming the brand for Mentions', async () => {
    await getInsightsAnswers('b1', 'mentions', {
      days: { dayFrom: '2026-11-01', dayTo: '2026-11-28' },
    });
    expect(call('prompt_results', 'gt')).toEqual([['mention_count', 0]]);
  });

  it('filters by where the answer names you, among the answers that do', async () => {
    tables.prompt_results = { data: [row({ mention_place: 'end' })], error: null };
    const page = await getInsightsAnswers('b1', 'visibility', {}, null, { place: 'end' });
    expect(call('prompt_results', 'eq')).toContainEqual(['mention_place', 'end']);
    expect(call('prompt_results', 'gt')).toEqual([['mention_count', 0]]);
    expect(page.answers[0].place).toBe('end');
  });

  it('filters by the form the answer names you in', async () => {
    tables.prompt_results = { data: [row({ mention_forms: ['table', 'list'] })], error: null };
    const page = await getInsightsAnswers('b1', 'visibility', {}, null, { form: 'table' });
    expect(call('prompt_results', 'contains')).toEqual([['mention_forms', ['table']]]);
    expect(call('prompt_results', 'gt')).toEqual([['mention_count', 0]]);
    expect(page.answers[0].forms).toEqual(['list', 'table']);
  });

  it('finds the answers in another language through their prompts', async () => {
    rpcResult = { data: ['p1', 'p2'], error: null };
    tables.prompt_results = {
      data: [row({ language_mismatch: true, answer_language: 'en', mention_count: 0 })],
      error: null,
    };
    const days = { dayFrom: '2026-12-24', dayTo: '2026-12-30' };
    const page = await getInsightsAnswers('b1', 'visibility', { days }, null, {
      language: 'other',
      platform: 'gemini-web',
      search: 'beans',
    });
    expect(rpcCalls[0]).toMatchObject({
      name: 'mentions_language_prompts',
      args: {
        p_brand_id: 'b1',
        p_date_from: '2026-12-24',
        p_date_to: '2026-12-30T23:59:59.999Z',
        p_search: 'beans',
      },
    });
    expect(call('prompt_results', 'in')).toContainEqual(['prompt_id', ['p1', 'p2']]);
    expect(call('prompt_results', 'eq')).toEqual(
      expect.arrayContaining([
        ['language_mismatch', true],
        ['platform', 'gemini-web'],
      ]),
    );
    // Naming you or not.
    expect(call('prompt_results', 'gt')).toEqual([]);
    expect(page.answers[0].otherLanguage).toBe('en');
  });

  it('reads no answers when no prompt has one in another language', async () => {
    rpcResult = { data: [], error: null };
    const page = await getInsightsAnswers('b1', 'visibility', {}, null, { language: 'other' });
    expect(page.answers).toEqual([]);
    expect(call('prompt_results', 'eq')).toEqual([]);
  });

  it('ignores a place it doesn’t know', async () => {
    await getInsightsAnswers('b1', 'visibility', {}, null, { place: 'short' as never });
    expect(call('prompt_results', 'eq')).toEqual([['brand_id', 'b1']]);
  });

  it('reads 26 to show 25 and says where the next page starts', async () => {
    const ids = Array.from(
      { length: 26 },
      (_, i) => `00000000-0000-4000-8000-${String(100 - i).padStart(12, '0')}`,
    );
    tables.prompt_results = {
      data: ids.map((id, i) =>
        row({ id, created_at: `2026-11-20T10:00:${String(59 - i).padStart(2, '0')}.123456+00:00` }),
      ),
      error: null,
    };
    const first = await getInsightsAnswers('b1', 'visibility');
    expect(call('prompt_results', 'limit')).toEqual([[26]]);
    expect(call('prompt_results', 'range')).toEqual([]);
    expect(call('prompt_results', 'or')).toEqual([]);
    expect(first.answers).toHaveLength(25);
    expect(first.nextCursor).toBe(`2026-11-20T10:00:35.123456+00:00|${ids[24]}`);

    // The next page starts after the last answer shown: keyset, no OFFSET.
    queries = [];
    tables.prompt_results = { data: [row({ id: ids[25] })], error: null };
    const second = await getInsightsAnswers('b1', 'visibility', undefined, first.nextCursor);
    expect(call('prompt_results', 'or')).toEqual([
      [
        `created_at.lt."2026-11-20T10:00:35.123456+00:00",and(created_at.eq."2026-11-20T10:00:35.123456+00:00",id.lt.${ids[24]})`,
      ],
    ]);
    expect(call('prompt_results', 'range')).toEqual([]);
    expect(second).toMatchObject({ nextCursor: null, pageSize: 25 });
  });

  it('reads the first page for a cursor it can’t read, never passing it on', async () => {
    for (const bad of [
      'nope',
      '2026-11-20T10:00:00Z|r1',
      'x),id.gt.0|00000000-0000-4000-8000-000000000001',
    ]) {
      queries = [];
      await getInsightsAnswers('b1', 'visibility', undefined, bad);
      expect(call('prompt_results', 'or')).toEqual([]);
    }
  });

  it("reads nothing for a brand outside the caller's organization", async () => {
    tables.brands = { data: null, error: null };
    const page = await getInsightsAnswers('other-org-brand', 'visibility');
    expect(page).toEqual({ answers: [], nextCursor: null, pageSize: 25 });
    expect(queries.map((q) => q.table)).toEqual(['brands']);
  });

  it('never calls an answer without text "not mentioned"', async () => {
    tables.prompt_results = {
      data: [
        row({ id: 'empty', response: '', mention_count: 0, mention_position: null }),
        row({ id: 'miss', response: 'Try Other Beans.', mention_count: 0, mention_position: null }),
      ],
      error: null,
    };
    const { answers } = await getInsightsAnswers('b1', 'visibility');
    expect(answers.map((a) => [a.id, a.status, a.excerpt])).toEqual([
      ['empty', 'noAnswer', ''],
      ['miss', 'notMentioned', 'Try Other Beans.'],
    ]);
  });

  it('throws when the read fails', async () => {
    tables.prompt_results = { data: null, error: { message: 'timeout' } };
    await expect(getInsightsAnswers('b1', 'visibility')).rejects.toThrow('timeout');
  });
});

/**
 * One answer a day (00609): when a prompt got two answers on an engine,
 * model and location the same UTC day, the list shows the later one, as
 * Visibility counts it.
 */
describe('getInsightsAnswers, one answer a day', () => {
  it('leaves out an answer a later one replaced on its day', async () => {
    tables.prompt_results = {
      data: [
        row({ id: 'later', created_at: '2026-12-11T10:09:40.000Z' }),
        row({ id: 'other', prompt_id: 'p2', created_at: '2026-12-11T10:09:30.000Z' }),
        row({ id: 'earlier', created_at: '2026-12-11T10:09:10.000Z' }),
        row({ id: 'yesterday', created_at: '2026-12-10T22:00:00.000Z' }),
      ],
      error: null,
    };
    replacedResult = { data: ['earlier'], error: null };
    const page = await getInsightsAnswers('b1', 'visibility');
    expect(rpcCalls).toEqual([
      {
        name: 'prompt_results_superseded',
        args: { p_brand_id: 'b1', p_day_from: '2026-12-10', p_day_to: '2026-12-11' },
      },
    ]);
    expect(page.answers.map((a) => a.id)).toEqual(['later', 'other', 'yesterday']);
  });

  it('starts the next page after the last answer read, even one left out', async () => {
    const rows = Array.from({ length: 26 }, (_, i) =>
      row({
        id: `r${i}`,
        created_at: new Date(Date.UTC(2026, 11, 11, 12, 50 - i)).toISOString(),
      }),
    );
    tables.prompt_results = { data: rows, error: null };
    replacedResult = { data: ['r24'], error: null };
    const page = await getInsightsAnswers('b1', 'visibility');
    expect(page.answers).toHaveLength(24);
    expect(page.answers.map((a) => a.id)).not.toContain('r24');
    expect(page.nextCursor).toBe(`${rows[24].created_at}|r24`);
  });

  it('asks nothing more for a page with no answers', async () => {
    tables.prompt_results = { data: [], error: null };
    const page = await getInsightsAnswers('b1', 'visibility');
    expect(page.answers).toEqual([]);
    expect(rpcCalls).toEqual([]);
  });

  it('throws when the replaced answers can’t be read', async () => {
    replacedResult = { data: null, error: { message: 'denied' } };
    await expect(getInsightsAnswers('b1', 'visibility')).rejects.toThrow('denied');
  });
});

describe('getInsightsAnswers with a funnel stage', () => {
  const id = (n: number) => `00000000-0000-0000-0000-${String(n).padStart(12, '0')}`;

  it("reads the stage's prompts, with the topic, and only their answers", async () => {
    rpcResult = { data: [id(1), id(2)], error: null };
    await getInsightsAnswers('b1', 'visibility', {
      topicId: 't1',
      stage: 'choose',
      days: { dayFrom: '2026-11-14', dayTo: '2026-11-20' },
    });
    expect(rpcCalls.filter((c) => c.name !== 'prompt_results_superseded')).toEqual([
      {
        name: 'insights_prompt_filter',
        args: { p_brand_id: 'b1', p_topic_id: 't1', p_intents: ['best-top', 'recommendation'] },
      },
    ]);
    expect(call('prompt_results', 'in')).toEqual([['prompt_id', [id(1), id(2)]]]);
  });

  it('reads nothing more when the stage holds no prompt', async () => {
    const page = await getInsightsAnswers('b1', 'visibility', { stage: 'learn' });
    expect(page).toEqual({ answers: [], nextCursor: null, pageSize: 25 });
    expect(queries.map((q) => q.table)).toEqual(['brands']);
  });

  it('reads a big stage a few hundred prompts at a time and merges the pages newest first', async () => {
    const ids = Array.from({ length: 700 }, (_, i) => id(i + 1));
    rpcResult = { data: ids, error: null };
    // Each part answers 26 answers, an hour apart, staggered by part.
    answersOf = (part) => {
      const n = ids.indexOf(part[0]) / 300;
      return Array.from({ length: 26 }, (_, i) =>
        row({
          id: id(10_000 + n * 100 + i),
          prompt_id: part[0],
          created_at: new Date(Date.UTC(2026, 10, 20, 23 - i, 40 - n * 10)).toISOString(),
        }),
      );
    };
    const page = await getInsightsAnswers('b1', 'visibility', { stage: 'learn' });
    const parts = queries.filter((q) => q.table === 'prompt_results');
    expect(parts.map((q) => (q.calls.find((c) => c[0] === 'in')?.[2] as string[]).length)).toEqual([
      300, 300, 100,
    ]);
    expect(page.answers).toHaveLength(25);
    const times = page.answers.map((a) => a.createdAt);
    expect([...times].sort().reverse()).toEqual(times);
    // The first three are each part's newest: 23:40, 23:30 and 23:20.
    expect(times.slice(0, 3)).toEqual([
      '2026-11-20T23:40:00.000Z',
      '2026-11-20T23:30:00.000Z',
      '2026-11-20T23:20:00.000Z',
    ]);
    expect(page.nextCursor).not.toBeNull();
  });

  it('ignores a stage it doesn’t know', async () => {
    await getInsightsAnswers('b1', 'visibility', { stage: 'nope' as never });
    expect(rpcCalls.map((c) => c.name)).toEqual(['prompt_results_superseded']);
    expect(call('prompt_results', 'in')).toEqual([]);
  });

  it('throws when the stage’s prompts can’t be read', async () => {
    rpcResult = { data: null, error: { message: 'denied' } };
    await expect(getInsightsAnswers('b1', 'visibility', { stage: 'learn' })).rejects.toThrow(
      'denied',
    );
  });
});
