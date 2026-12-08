import { beforeEach, describe, expect, it } from 'vitest';
import { topicOfSuggestions } from './suggested-topics';

/**
 * The topic an Insights opportunity's suggestions go under when it is sent
 * to the Action Center: a list of suggestions makes no topic, so one the
 * brand doesn't have yet is made now, and the suggestions are put under it.
 */

interface Row {
  id: string;
  topic_id: string | null;
  topic_name: string;
  status: string;
}

let topics: { id: string; name: string }[];
let suggestions: Row[];
let made: string[];
let links: { topicId: string; ids: string[] }[];

/** A query that filters the test's rows as the client would, and records writes. */
function client() {
  return {
    from: (table: string) => {
      const filters: ((row: Row) => boolean)[] = [];
      let insert: { name: string } | null = null;
      let update: { topic_id: string } | null = null;
      let ids: string[] = [];
      const chain = {
        select: () => chain,
        eq: (col: string, val: unknown) => {
          if (col !== 'brand_id' && col !== 'is_active') {
            filters.push((r) => r[col as keyof Row] === val);
          }
          return chain;
        },
        in: (col: string, val: string[]) => {
          if (col === 'id') ids = val;
          filters.push((r) => val.includes(r[col as keyof Row] as string));
          return chain;
        },
        is: (col: string, val: null) => {
          filters.push((r) => r[col as keyof Row] === val);
          return chain;
        },
        limit: () => chain,
        insert: (row: { name: string }) => {
          insert = row;
          return chain;
        },
        update: (row: { topic_id: string }) => {
          update = row;
          return chain;
        },
        single: async () => {
          made.push(insert!.name);
          const topic = { id: `made-${made.length}`, name: insert!.name };
          topics.push(topic);
          return { data: topic, error: null };
        },
        then: (resolve: (r: unknown) => void) => {
          if (update) {
            links.push({ topicId: update.topic_id, ids });
            return resolve({ error: null });
          }
          resolve({
            data:
              table === 'topics' ? topics : suggestions.filter((r) => filters.every((f) => f(r))),
            error: null,
          });
        },
      };
      return chain;
    },
  } as unknown as Parameters<typeof topicOfSuggestions>[0];
}

const row = (id: string, topicName: string, over: Partial<Row> = {}): Row => ({
  id,
  topic_id: null,
  topic_name: topicName,
  status: 'new',
  ...over,
});

beforeEach(() => {
  topics = [{ id: 't-espresso', name: 'Espresso' }];
  suggestions = [];
  made = [];
  links = [];
});

describe('topicOfSuggestions', () => {
  it('makes the topic the suggestions name, and puts its suggestions under it', async () => {
    suggestions = [
      row('s1', 'Cold Brew'),
      row('s2', 'cold  brew'),
      row('s3', 'Cold Brew', { status: 'dismissed' }),
      row('s4', 'Espresso'),
    ];
    expect(await topicOfSuggestions(client(), 'b1', ['s1', 's2'])).toEqual({
      topicId: 'made-1',
      madeTopicId: 'made-1',
    });
    expect(made).toEqual(['Cold Brew']);
    // The waiting ones of its name; a dismissed one stays as it was.
    expect(links).toEqual([{ topicId: 'made-1', ids: ['s1', 's2'] }]);
  });

  it("uses the brand's topic of their name, making none", async () => {
    suggestions = [row('s1', 'espresso'), row('s2', 'Espresso')];
    expect(await topicOfSuggestions(client(), 'b1', ['s1', 's2'])).toEqual({
      topicId: 't-espresso',
      madeTopicId: null,
    });
    expect(made).toEqual([]);
    expect(links).toEqual([{ topicId: 't-espresso', ids: ['s1', 's2'] }]);
  });

  it('keeps suggestions already under their topic as they are', async () => {
    suggestions = [row('s1', 'Espresso', { topic_id: 't-espresso', status: 'added' })];
    expect(await topicOfSuggestions(client(), 'b1', ['s1'])).toEqual({
      topicId: 't-espresso',
      madeTopicId: null,
    });
    expect(links).toEqual([]);
  });

  it('is null when none of the suggestions is still waiting or added', async () => {
    suggestions = [row('s1', 'Cold Brew', { status: 'dismissed' })];
    expect(await topicOfSuggestions(client(), 'b1', ['s1'])).toBeNull();
    expect(made).toEqual([]);
  });

  it('makes no topic on a brand without one', async () => {
    topics = [];
    suggestions = [row('s1', 'Cold Brew')];
    expect(await topicOfSuggestions(client(), 'b1', ['s1'])).toBeNull();
    expect(made).toEqual([]);
  });
});
