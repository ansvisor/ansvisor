import { describe, expect, it } from 'vitest';
import { suggestionBatches } from './suggestion-batches';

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
