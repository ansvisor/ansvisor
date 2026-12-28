import { describe, expect, it } from 'vitest';
import { mostSearchedFirst, suggestionBatches } from './suggestion-batches';

const at = (iso: string) => ({ generatedAt: iso });

describe('suggestionBatches', () => {
  it('heads nothing while the list holds one list', () => {
    expect(suggestionBatches([])).toEqual([]);
    expect(
      suggestionBatches([at('2026-12-22T15:40:00.100Z'), at('2026-12-22T15:40:00.900Z')]),
    ).toEqual([]);
  });

  it('heads each list, the newest first, with its count', () => {
    const list = [
      at('2026-12-22T15:40:01Z'),
      at('2026-12-22T15:40:02Z'),
      at('2026-12-22T11:05:00Z'),
      at('2026-12-22T11:05:00Z'),
      at('2026-12-22T11:05:00Z'),
    ];
    expect(suggestionBatches(list)).toEqual([
      { start: 0, at: '2026-12-22T15:40:01Z', count: 2, newest: true },
      { start: 2, at: '2026-12-22T11:05:00Z', count: 3, newest: false },
    ]);
  });
});

describe('mostSearchedFirst', () => {
  const row = (id: string, minute: number, source: string, answers?: number) => ({
    id,
    source,
    generatedAt: `2026-12-28T10:0${minute}:00Z`,
    sourceData: answers === undefined ? null : { answers },
  });

  it('puts each round’s fan-outs most searched first, and moves nothing else', () => {
    const list = [
      row('a', 5, 'fanout', 1),
      row('b', 5, 'llm'),
      row('c', 5, 'fanout', 7),
      row('d', 5, 'fanout'),
      row('e', 5, 'fanout', 3),
      row('f', 2, 'fanout', 1),
      row('g', 2, 'fanout', 9),
    ];
    expect(mostSearchedFirst(list).map((s) => s.id)).toEqual(['c', 'b', 'e', 'a', 'd', 'g', 'f']);
  });
});
