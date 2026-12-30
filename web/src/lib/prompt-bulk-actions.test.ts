/**
 * prompt-bulk-actions.test.ts  (PROMPT-006)
 *
 * The prompts table's bulk action bar: selecting the page, capping a bulk
 * "Suggest content", summing up how it went, and deleting in small batches.
 */

import { describe, expect, test } from 'vitest';
import type { ContentUsage } from '@/lib/content-usage';
import {
  allSelected,
  bulkSuggestBlock,
  bulkSuggestSummary,
  deleteInBatches,
  emptyTally,
  PROMPT_DELETE_BATCH,
  runInTurn,
  tallyOutcome,
  toggleAll,
} from './prompt-bulk-actions';
import type { PromptSuggestionOutcome } from '@/lib/content-job';
import { createTranslator } from 'next-intl';
import messages from '../../messages/en.json';
import trMessages from '../../messages/tr.json';
import type { BulkWords } from './prompt-bulk-actions';

const wordsIn = (m: typeof messages): BulkWords => {
  const t = createTranslator({ locale: 'en', messages: m, namespace: 'prompts.outcomes.bulk' });
  return (key, values) => t(key as never, values as never);
};
const words = wordsIn(messages);
const block = (
  count: number,
  usage: ContentUsage | null,
  opts: { unavailable?: boolean; isLocked?: boolean } = {},
) => bulkSuggestBlock(count, usage, opts, words);
const summary = (tally: Parameters<typeof bulkSuggestSummary>[0]) =>
  bulkSuggestSummary(tally, words);

const usage = (remaining: number, perRequest = 3, limit = 10): ContentUsage => ({
  plan: 'starter',
  planName: 'Starter',
  periodStart: null,
  periodEnd: null,
  opportunities: { used: limit - remaining, limit, remaining, perRequest },
  briefs: { used: 0, limit: 10, remaining: 10 },
});

describe('selecting the page', () => {
  test('the header selects every row on the page, then clears them', () => {
    const page = ['a', 'b', 'c'];
    const some = new Set(['a']);
    expect(allSelected(page, some)).toBe(false);
    const all = toggleAll(page, some);
    expect([...all]).toEqual(page);
    expect(allSelected(page, all)).toBe(true);
    expect(toggleAll(page, all).size).toBe(0);
  });

  test('an empty page is never "all selected"', () => {
    expect(allSelected([], new Set())).toBe(false);
  });
});

describe('bulkSuggestBlock', () => {
  test('allows up to what one "+ New" request may ask for', () => {
    expect(block(3, usage(10))).toBeNull();
    expect(block(4, usage(10))).toBe('Select up to 3 to suggest content');
  });

  test('never more than is left of the month', () => {
    expect(block(2, usage(1))).toBe('Select up to 1 to suggest content');
    expect(block(1, usage(0))).toBe('Monthly limit reached');
  });

  test('an unlimited plan still takes the per-request cap', () => {
    expect(block(5, usage(-1, 5, -1))).toBeNull();
    expect(block(6, usage(-1, 5, -1))).toBe('Select up to 5 to suggest content');
  });

  test('never blocks without an active plan: 0 of 0 is no plan, and the click opens its dialog', () => {
    expect(block(1, { ...usage(0, 0, 0), noPlan: true })).toBeNull();
    // A read-only workspace reads the same, marked or not.
    expect(block(1, usage(0, 0, 0), { isLocked: true })).toBeNull();
    expect(block(1, usage(0, 0, 0))).toBe('Monthly limit reached');
  });

  test('waits for the quota before asking for anything', () => {
    expect(block(1, null)).toBe('Checking your content quota…');
  });

  test("falls back to the smallest cap when the quota can't be read", () => {
    expect(block(3, null, { unavailable: true })).toBeNull();
    expect(block(4, null, { unavailable: true })).toBe('Select up to 3 to suggest content');
  });
});

describe('bulkSuggestSummary', () => {
  const run = (...outcomes: Parameters<typeof tallyOutcome>[1][]) => {
    const tally = emptyTally(outcomes.length);
    for (const o of outcomes) tallyOutcome(tally, o);
    return tally;
  };

  test('leads with what was written and lists the rest', () => {
    expect(
      summary(
        run(
          { kind: 'created', opportunityId: 'o1' },
          { kind: 'created', opportunityId: 'o2' },
          { kind: 'existing', opportunityId: 'o3' },
          { kind: 'nothing' },
        ),
      ),
    ).toEqual({
      tone: 'success',
      title: '2 content suggestions created',
      description: '1 already had one · 1 needs tracked answers and a prompt group first',
    });
  });

  test('says when every prompt already had one', () => {
    expect(
      summary(
        run({ kind: 'existing', opportunityId: 'o1' }, { kind: 'existing', opportunityId: 'o2' }),
      ),
    ).toMatchObject({ tone: 'info', title: 'These prompts already have content suggestions' });
  });

  test('counts the prompts the monthly limit stopped', () => {
    const tally = emptyTally(3);
    tallyOutcome(tally, { kind: 'created', opportunityId: 'o1' });
    tallyOutcome(tally, { kind: 'limited' });
    expect(summary(tally)).toEqual({
      tone: 'success',
      title: '1 content suggestion created',
      description: 'Monthly limit reached · 2 not started',
    });
  });

  test('reports a limit hit before anything as an error', () => {
    const tally = emptyTally(2);
    tallyOutcome(tally, { kind: 'limited' });
    expect(summary(tally)).toMatchObject({
      tone: 'error',
      title: 'Monthly content limit reached.',
    });
  });

  test('reports a run where everything failed as an error', () => {
    expect(
      summary(run({ kind: 'failed', message: 'x' }, { kind: 'failed', message: null })),
    ).toEqual({
      tone: 'error',
      title: "Couldn't write content suggestions",
      description: '2 failed',
    });
  });

  test('keeps jobs still being written apart from failures', () => {
    expect(summary(run({ kind: 'timeout' }, { kind: 'nothing' }))).toEqual({
      tone: 'info',
      title: 'No new content suggestions',
      description: '1 needs tracked answers and a prompt group first · 1 still being written',
    });
  });
});

describe('runInTurn', () => {
  test('asks for one prompt at a time, in order', async () => {
    const log: string[] = [];
    const tally = await runInTurn(['a', 'b'], async (item) => {
      log.push(`start ${item}`);
      await Promise.resolve();
      log.push(`end ${item}`);
      return { kind: 'created', opportunityId: `o-${item}` };
    });
    expect(log).toEqual(['start a', 'end a', 'start b', 'end b']);
    expect(tally.created).toEqual(['o-a', 'o-b']);
  });

  test.each<[string, PromptSuggestionOutcome, string]>([
    ['the monthly limit', { kind: 'limited' }, 'Monthly content limit reached.'],
    ['a job that outlives the wait', { kind: 'timeout' }, 'No new content suggestions'],
  ])('stops at %s', async (_name, stop, title) => {
    const seen: number[] = [];
    const tally = await runInTurn([1, 2, 3], async (item) => {
      seen.push(item);
      return item === 1 ? { kind: 'created', opportunityId: 'o1' } : stop;
    });
    expect(seen).toEqual([1, 2]);
    expect(summary(tally).description).toBe(
      stop.kind === 'limited'
        ? 'Monthly limit reached · 2 not started'
        : '1 still being written · 1 not started',
    );
    expect(summary({ ...tally, created: [] }).title).toBe(title);
  });
});

describe('deleteInBatches', () => {
  const ids = ['p1', 'p2', 'p3', 'p4', 'p5', 'p6', 'p7'];

  test('deletes a few prompts per call, one call after another', async () => {
    const log: string[] = [];
    const progress: number[] = [];
    const result = await deleteInBatches(
      ids,
      async (batch) => {
        log.push(`start ${batch.join(',')}`);
        await Promise.resolve();
        log.push(`end ${batch.join(',')}`);
        return { deletedIds: batch };
      },
      (done) => progress.push(done),
    );
    expect(PROMPT_DELETE_BATCH).toBe(3);
    expect(log).toEqual([
      'start p1,p2,p3',
      'end p1,p2,p3',
      'start p4,p5,p6',
      'end p4,p5,p6',
      'start p7',
      'end p7',
    ]);
    expect(progress).toEqual([3, 6, 7]);
    expect(result).toEqual({ deletedIds: ids, keptIds: [], failed: false, tooLong: false });
  });

  test('stops at a failed call: earlier batches stay deleted, the rest is kept', async () => {
    const asked: string[][] = [];
    const progress: number[] = [];
    const result = await deleteInBatches(
      ids,
      async (batch) => {
        asked.push(batch);
        return asked.length === 2
          ? { error: 'canceling statement due to statement timeout' }
          : { deletedIds: batch };
      },
      (done) => progress.push(done),
    );
    // The third batch is never asked for.
    expect(asked).toEqual([
      ['p1', 'p2', 'p3'],
      ['p4', 'p5', 'p6'],
    ]);
    expect(progress).toEqual([3]);
    expect(result).toEqual({
      deletedIds: ['p1', 'p2', 'p3'],
      keptIds: ['p4', 'p5', 'p6', 'p7'],
      failed: true,
      tooLong: false,
    });
  });

  test('a call that throws counts as a failed call', async () => {
    const result = await deleteInBatches(ids, async () => {
      throw new Error('network');
    });
    expect(result).toEqual({ deletedIds: [], keptIds: ids, failed: true, tooLong: false });
  });

  test('keeps prompts RLS left out and carries on', async () => {
    const result = await deleteInBatches(ids, async (batch) => ({
      deletedIds: batch.filter((id) => id !== 'p2'),
    }));
    expect(result).toEqual({
      deletedIds: ['p1', 'p3', 'p4', 'p5', 'p6', 'p7'],
      keptIds: ['p2'],
      failed: false,
      tooLong: false,
    });
  });

  test('makes no call for an empty list', async () => {
    let calls = 0;
    const result = await deleteInBatches([], async () => {
      calls += 1;
      return { deletedIds: [] };
    });
    expect(calls).toBe(0);
    expect(result).toEqual({ deletedIds: [], keptIds: [], failed: false, tooLong: false });
  });

  test('goes on past a prompt whose history takes too long, and says so', async () => {
    const result = await deleteInBatches(['p1', 'p2', 'p3', 'p4'], async (batch) =>
      batch.includes('p1') ? { deletedIds: [], tooLong: true } : { deletedIds: batch },
    );
    expect(result).toMatchObject({ deletedIds: ['p4'], failed: false, tooLong: true });
  });
});

describe('the bar’s words in the person’s language (UX-17)', () => {
  test('come from the messages, not English in the code', () => {
    const tr = wordsIn(trMessages as unknown as typeof messages);
    const tally = emptyTally(2);
    tallyOutcome(tally, { kind: 'created', opportunityId: 'o1' });
    tallyOutcome(tally, { kind: 'failed', message: null });
    expect(bulkSuggestSummary(tally, tr)).toEqual({
      tone: 'success',
      title: '1 içerik önerisi oluşturuldu',
      description: '1 tanesi başarısız oldu',
    });
    expect(bulkSuggestBlock(4, usage(10), {}, tr)).toBe('İçerik önermek için en fazla 3 seçin');
  });
});
