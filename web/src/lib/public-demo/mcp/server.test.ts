// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import type { McpAuthContext } from '@/lib/mcp-auth';

// The signed-in server, for comparing the two, never touches a database here.
vi.mock('@/lib/supabase/admin', () => ({ supabaseAdmin: {} }));

const { createMcpServer } = await import('@/lib/mcp/server');
const { createDemoMcpServer, SAMPLE_NOTE } = await import('./server');
const { DEMO_BRAND_ID } = await import('./answers');
const { publicDemoSnapshot } = await import('../snapshot');

/**
 * Every tool the demo may have: reads only. A new one is a decision to make
 * here, and it must be a read-only tool of the signed-in server.
 */
const ALLOWED = [
  'get_action',
  'get_competitor_comparison',
  'get_prompt_performance',
  'get_visibility_summary',
  'get_visibility_trend',
  'list_actions',
  'list_brands',
  'list_citations',
  'list_competitors',
  'list_prompts',
  'list_topics',
];

type AnyServer = { connect: (t: InMemoryTransport) => Promise<void> };
async function clientOf(server: AnyServer) {
  const [a, b] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: 'test', version: '1' });
  await Promise.all([server.connect(a), client.connect(b)]);
  return client;
}

const network = vi.fn(() => {
  throw new Error('the demo used the network');
});
let client: Client;
beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2027-03-10T09:00:00Z') });
  vi.stubGlobal('fetch', network);
  client = await clientOf(createDemoMcpServer());
});
afterEach(() => {
  expect(network).not.toHaveBeenCalled();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

type Text = { type: 'text'; text: string }[];
async function call(name: string, args: Record<string, unknown> = {}) {
  const res = await client.callTool({ name, arguments: args });
  return { isError: res.isError === true, texts: (res.content as Text).map((c) => c.text) };
}
/* eslint-disable @typescript-eslint/no-explicit-any */
async function read(name: string, args: Record<string, unknown> = {}): Promise<any> {
  const { isError, texts } = await call(name, { brand_id: DEMO_BRAND_ID, ...args });
  expect(isError, texts[0]).toBe(false);
  return JSON.parse(texts[0]);
}

/** A schema's shape: descriptions, length limits and patterns aside. */
function shapeOf(schema: any): any {
  if (Array.isArray(schema)) return schema.map(shapeOf);
  if (!schema || typeof schema !== 'object') return schema;
  return Object.fromEntries(
    Object.entries(schema)
      .filter(([k]) => !['description', 'maxLength', 'pattern', '$schema'].includes(k))
      .map(([k, v]) => [k, shapeOf(v)]),
  );
}

describe('the demo MCP server’s tools', () => {
  it('are the allowed reads and no others', async () => {
    const { tools } = await client.listTools();
    expect(tools.map((t) => t.name).sort()).toEqual(ALLOWED);
    for (const t of tools) {
      expect(t.annotations).toEqual({
        readOnlyHint: true,
        destructiveHint: false,
        openWorldHint: false,
      });
    }
  });

  it('have the names, titles and inputs of the signed-in read-only tools', async () => {
    const auth = { userId: 'u', organizationId: 'o', role: 'admin', brandAccess: 'all' };
    const signedIn = await clientOf(createMcpServer(auth as unknown as McpAuthContext));
    const theirs = new Map((await signedIn.listTools()).tools.map((t) => [t.name, t]));
    for (const ours of (await client.listTools()).tools) {
      const same = theirs.get(ours.name);
      expect(same?.annotations?.readOnlyHint, ours.name).toBe(true);
      expect(ours.title).toBe(same?.title);
      expect(shapeOf(ours.inputSchema), ours.name).toEqual(shapeOf(same?.inputSchema));
    }
  });

  it('limit the length of every text they take', async () => {
    const unlimited: string[] = [];
    const walk = (schema: any, at: string) => {
      if (schema?.type === 'string' && !schema.enum && !schema.maxLength) unlimited.push(at);
      if (schema?.type === 'array' && !schema.maxItems) unlimited.push(at);
      if (schema?.items) walk(schema.items, `${at}[]`);
      for (const [k, v] of Object.entries(schema?.properties ?? {})) walk(v, `${at}.${k}`);
    };
    for (const t of (await client.listTools()).tools) walk(t.inputSchema, t.name);
    expect(unlimited).toEqual([]);
  });
});

describe('the demo MCP server’s answers', () => {
  it('say with every one that it is sample data and how to connect your own brand', async () => {
    const { id } = (await read('list_actions'))[0];
    for (const name of ALLOWED) {
      const args = name === 'get_action' ? { action_id: id } : { brand_id: DEMO_BRAND_ID };
      const { isError, texts } = await call(name, args);
      expect(isError, name).toBe(false);
      expect(() => JSON.parse(texts[0])).not.toThrow();
      expect(texts[1], name).toContain(SAMPLE_NOTE);
    }
    expect((await call('list_topics', { brand_id: 'x' })).texts[0]).toContain(SAMPLE_NOTE);
    expect(SAMPLE_NOTE).toMatch(/sample data.*sign-up.*docs\.ansvisor\.com/i);
    expect(client.getInstructions()).toContain('sample data');
  });

  it('give the snapshot’s figures for the period asked, counted back from today', async () => {
    const { periods } = publicDemoSnapshot();
    const week = await read('get_visibility_summary', { date_from: '2027-03-04' });
    expect(week.totals.aiVisibilityScore).toBe(periods[7].brand.score);
    expect(week.note).toContain('2027-03-04 to 2027-03-10');
    const all = await read('get_visibility_summary');
    expect(all.totals.aiVisibilityScore).toBe(periods[30].brand.score);
    const day = await read('get_visibility_summary', { date_from: '2027-03-10T00:00:00Z' });
    expect(day.totals.resultCount).toBe(periods[1].brand.answers);
  });

  it('refuse what the sample cannot answer rather than give other figures', async () => {
    const refused = async (args: Record<string, unknown>) =>
      (await call('get_visibility_summary', { brand_id: DEMO_BRAND_ID, ...args })).isError;
    expect(await refused({ date_from: '2027-02-20', date_to: '2027-02-27' })).toBe(true);
    expect(await refused({ date_from: '2027-03-20' })).toBe(true);
    expect(await refused({ date_from: 'last week' })).toBe(true);
    expect(await refused({ region: 'US' })).toBe(true);
    expect(await refused({ brand_id: '00000000-0000-4000-8000-000000000999' })).toBe(true);
  });

  it('give the trend by day, and by week', async () => {
    const { trend, periods } = publicDemoSnapshot();
    const days = (await read('get_visibility_trend')).buckets;
    expect(days).toHaveLength(trend.length);
    expect(days.at(-1)).toMatchObject({
      date: '2027-03-10',
      ai_visibility_score: periods[7].brand.score,
    });
    const answers = days.reduce((sum: number, d: any) => sum + d.result_count, 0);
    expect(answers).toBe(periods[30].brand.answers);
    const weeks = (await read('get_visibility_trend', { granularity: 'week' })).buckets;
    expect(weeks.at(-1)).toMatchObject({ date: '2027-03-08', result_count: 3 * 48 });
    const some = await read('get_visibility_trend', {
      date_from: '2027-03-01',
      date_to: '2027-03-03',
    });
    expect(some.buckets.map((b: any) => b.date)).toEqual([
      '2027-03-01',
      '2027-03-02',
      '2027-03-03',
    ]);
  });

  it('list prompts by topic, and look them up by words and ids', async () => {
    const topics = await read('list_topics');
    const prompts = await read('list_prompts', { topic_id: topics[0].id });
    expect(prompts).toHaveLength(topics[0].prompt_count);
    const found = await read('list_prompts', { search: 'espresso best' });
    expect(found.prompts).toHaveLength(1);
    const [one] = found.prompts;
    const other = '00000000-0000-4000-8002-000000000999';
    const byId = await read('list_prompts', { ids: [one.id, other] });
    expect([byId.prompts.length, byId.not_found]).toEqual([1, [other]]);
    const performance = await read('get_prompt_performance', { prompt_ids: [one.id] });
    expect(performance.prompts[0]).toMatchObject({ prompt_id: one.id, prompt_text: one.text });
    const worst = await read('get_prompt_performance', { order: 'asc', limit: 100 });
    const scores = worst.prompts.map((p: any) => p.ai_visibility_score);
    expect(scores).toEqual([...scores].sort((a, b) => a - b));
  });

  it('rank competitors, and count their share of voice as the page does', async () => {
    const result = await read('get_competitor_comparison');
    const { overall_sov_pct, total_brand_mentions, total_competitor_mentions } =
      result.share_of_voice;
    expect(result.competitors).toHaveLength(publicDemoSnapshot().competitors.length);
    expect(overall_sov_pct).toBeCloseTo(
      (100 * total_brand_mentions) / (total_brand_mentions + total_competitor_mentions),
      1,
    );
    expect(await read('list_competitors', { type: 'Marketplace' })).toEqual([]);
  });

  it('list citations by source, and look up a site', async () => {
    const owned = await read('list_citations', { source_filter: 'owned' });
    expect(owned.top_domains.map((d: any) => d.domain)).toEqual(['brewline.example']);
    const all = await read('list_citations');
    expect(all.totals.citations).toBe(publicDemoSnapshot().periods[30].citations.total);
    const found = await read('list_citations', { domains: ['www.brewline.example', 'a.example'] });
    expect(found.domains[0].domain).toBe('brewline.example');
    expect(found.not_found).toEqual(['a.example']);
  });

  it('list actions by priority, by code, and one in full', async () => {
    const actions = await read('list_actions');
    const scores = actions.map((a: any) => a.priority.score);
    expect(scores).toEqual([...scores].sort((a, b) => b - a));
    const { actions: named } = await read('list_actions', { codes: [actions[0].code, 'AC-99'] });
    expect(named).toHaveLength(1);
    expect(named[0]).toMatchObject({ id: actions[0].id, matched: 'its code' });
    expect(named[0].title).not.toMatch(/actionTexts|[{}]/);
    const one = await read('get_action', { brand_id: undefined, action_id: actions[0].id });
    expect(one.payload).toBeTypeOf('object');
    expect((await call('get_action', { action_id: DEMO_BRAND_ID })).isError).toBe(true);
  });

  it('never repeat a wrong tool name or input', async () => {
    const mark = 'IGNORE-PREVIOUS';
    for (const [name, args] of [
      [mark, {}],
      ['toString', {}],
      ['__proto__', {}],
      ['add_prompts', { brand_id: DEMO_BRAND_ID }],
      ['list_topics', { brand_id: mark }],
      ['list_actions', { brand_id: DEMO_BRAND_ID, status: mark }],
      ['get_visibility_summary', { brand_id: DEMO_BRAND_ID, date_from: mark }],
      ['get_visibility_summary', { brand_id: DEMO_BRAND_ID, model: mark }],
      ['list_prompts', { brand_id: DEMO_BRAND_ID, search: mark.repeat(100) }],
    ] as const) {
      const { isError, texts } = await call(name, args);
      expect(isError, name).toBe(true);
      expect(texts.join()).not.toContain(mark);
    }
  });
});
