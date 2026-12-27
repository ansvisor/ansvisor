import { beforeEach, describe, expect, it } from 'vitest';
import { mentionsWindow } from '@/lib/mentions-filters';
import { DEFAULT_MENTIONS_TABLE } from '@/lib/mentions-list';
import {
  pageOfNameNotes,
  parseNameNote,
  readNameNotes,
  readNotedMentions,
} from './name-notes-read';

type Client = Parameters<typeof readNameNotes>[0];

// Every filter call is recorded; awaiting a read gives its table's result.
const calls: unknown[][] = [];
const results: Record<string, { data: unknown[] | null; error: { message: string } | null }> = {};
const client = {
  from: (table: string) => {
    const read: Record<string, unknown> = {
      then: (resolve: (value: unknown) => void) => resolve(results[table]),
    };
    for (const method of ['select', 'eq', 'neq', 'gt', 'gte', 'lt', 'order', 'limit'])
      read[method] = (...args: unknown[]) => (calls.push([table, method, ...args]), read);
    return read;
  },
} as unknown as Client;

const answer = (id: string, over: Record<string, unknown> = {}, note = {}) => ({
  reason: 'place',
  host: null,
  prompt_results: {
    id,
    created_at: `2026-12-2${id.slice(1)}T06:00:00Z`,
    prompt_id: 'p1',
    platform: 'chatgpt-web',
    model_used: 'gpt-5',
    region: 'US',
    sentiment: 'positive',
    mention_count: 1,
    mention_position: 1,
    mentioned_entity_count: 2,
    competitor_mentions: [
      { competitor_id: 'c1', name: 'Brask & Elm', mention_count: 1, mention_position: 2 },
      { competitor_id: 'c2', name: 'Harlow', mention_count: 0 },
    ],
    prompts: { text: 'Best oak tables', topic_id: 't1', topics: { name: 'Furniture' } },
    ...over,
  },
  ...note,
});
const WEEK = { from: '2026-12-20T00:00:00Z', to: '2026-12-27T12:00:00Z' };
const ids = (rows: { id: string }[]) => rows.map((r) => r.id);

beforeEach(() => {
  calls.length = 0;
  results.brand_domains = { data: [{ domain: 'https://www.tarnwick.example' }], error: null };
  results.prompt_result_name_notes = { data: [], error: null };
});

describe('parseNameNote', () => {
  it('keeps a person, a place and another site, and drops the brand’s own site', () => {
    expect(parseNameNote({ reason: 'person', host: null }, [])).toEqual({
      reason: 'person',
      host: null,
    });
    const site = { reason: 'site', host: 'tarnwickplumbing.example' };
    expect(parseNameNote(site, ['tarnwick.example'])).toEqual(site);
    expect(parseNameNote(site, ['https://www.tarnwickplumbing.example/'])).toBeNull();
    expect(parseNameNote({ reason: 'site', host: null }, [])).toBeNull();
    expect(parseNameNote({ reason: 'unknown', host: null }, [])).toBeNull();
  });
});

describe('readNameNotes', () => {
  it('reads one answer’s note within its brand', async () => {
    results.prompt_result_name_notes.data = [
      { prompt_result_id: 'r1', reason: 'place', host: null },
    ];
    const notes = await readNameNotes(client, 'b1', { resultId: 'r1' });
    expect(notes.get('r1')).toEqual({ reason: 'place', host: null });
    expect(calls).toContainEqual(['prompt_result_name_notes', 'eq', 'brand_id', 'b1']);
    expect(calls).toContainEqual(['prompt_result_name_notes', 'eq', 'prompt_result_id', 'r1']);
  });

  it('is empty when the table is not there yet, and reads no domains without a note', async () => {
    expect((await readNameNotes(client, 'b1', { promptId: 'p1' })).size).toBe(0);
    expect(calls.some(([table]) => table === 'brand_domains')).toBe(false);
    results.prompt_result_name_notes = { data: null, error: { message: 'no such table' } };
    expect((await readNameNotes(client, 'b1', { promptId: 'p1' })).size).toBe(0);
  });
});

describe('readNotedMentions', () => {
  it('reads the brand’s window under the page filters, as table rows', async () => {
    results.prompt_result_name_notes.data = [answer('r1')];
    const rows = await readNotedMentions(
      client,
      'b1',
      { ...WEEK, platform: 'chatgpt-web', region: 'US' },
      DEFAULT_MENTIONS_TABLE,
    );
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      id: 'r1',
      promptText: 'Best oak tables',
      topicName: 'Furniture',
      coMentioned: [{ competitorId: 'c1', name: 'Brask & Elm', position: 2 }],
      nameNote: { reason: 'place', host: null },
    });
    for (const call of [
      ['eq', 'brand_id', 'b1'],
      ['gte', 'created_at', '2026-12-20T00:00:00.000Z'],
      ['lt', 'created_at', '2026-12-28T00:00:00.000Z'],
      ['gt', 'prompt_results.mention_count', 0],
      ['eq', 'prompt_results.platform', 'chatgpt-web'],
      ['eq', 'prompt_results.region', 'US'],
    ])
      expect(calls).toContainEqual(['prompt_result_name_notes', ...call]);
  });

  it('follows the topic, the search and the table’s sentiment and competitor', async () => {
    results.prompt_result_name_notes.data = [
      answer('r1'),
      answer('r2', { sentiment: null, competitor_mentions: null }),
      answer('r3', { prompts: { text: 'Oak desks', topic_id: null, topics: null } }),
      answer('r4', {}, { reason: 'site', host: 'shop.tarnwick.example' }),
    ];
    const read = (query = {}, table = {}) =>
      readNotedMentions(
        client,
        'b1',
        { ...WEEK, ...query },
        { ...DEFAULT_MENTIONS_TABLE, ...table },
      ).then(ids);
    expect(await read()).toEqual(['r3', 'r2', 'r1']);
    expect(await read({ topicId: 't1' })).toEqual(['r2', 'r1']);
    expect(await read({ search: 'DESKS' })).toEqual(['r3']);
    expect(await read({}, { sentiment: 'neutral' })).toEqual(['r2']);
    expect(await read({}, { competitor: 'none' })).toEqual(['r2']);
    expect(await read({}, { competitor: 'c1' })).toEqual(['r3', 'r1']);
    expect(await read({}, { competitor: 'c2' })).toEqual([]);
    expect(await read({}, { sort: 'oldest' })).toEqual(['r1', 'r2', 'r3']);
  });

  it('groups the largest group first', async () => {
    results.prompt_result_name_notes.data = [
      answer('r3', { prompt_id: 'p2' }),
      answer('r1'),
      answer('r2'),
    ];
    const rows = await readNotedMentions(client, 'b1', WEEK, {
      ...DEFAULT_MENTIONS_TABLE,
      group: 'prompt',
    });
    expect(rows.map((r) => [r.id, r.groupKey, r.groupCount])).toEqual([
      ['r2', 'p1', 2],
      ['r1', 'p1', 2],
      ['r3', 'p2', 1],
    ]);
  });

  it('throws on a failed read', async () => {
    results.prompt_result_name_notes = { data: null, error: { message: 'boom' } };
    await expect(readNotedMentions(client, 'b1', WEEK, DEFAULT_MENTIONS_TABLE)).rejects.toThrow(
      'boom',
    );
  });
});

describe('pageOfNameNotes', () => {
  it('cuts pages of 100', () => {
    const rows = Array.from({ length: 130 }, (_, i) => ({ id: String(i) })) as never[];
    expect(pageOfNameNotes(rows, 0)).toHaveLength(100);
    expect(pageOfNameNotes(rows, 1)).toHaveLength(30);
  });
});

describe('mentionsWindow', () => {
  it('takes whole UTC days, and the exact window under two', () => {
    const now = new Date('2026-12-28T10:00:00Z');
    expect(mentionsWindow({ from: '2026-12-21T10:00:00Z' }, now)).toEqual({
      start: new Date('2026-12-22T00:00:00Z'),
      end: new Date('2026-12-29T00:00:00Z'),
    });
    expect(mentionsWindow({ from: '2026-12-27T10:00:00Z' }, now)).toEqual({
      start: new Date('2026-12-27T10:00:00Z'),
      end: new Date('2026-12-28T10:00:00.001Z'),
    });
  });
});
