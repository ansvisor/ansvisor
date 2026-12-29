import { describe, expect, it } from 'vitest';
import {
  changeSplit,
  fillNote,
  openFill,
  parsePromptFill,
  tomorrowCount,
  withOwnList,
  type FillShare,
  type FillSource,
} from './fill';

/** The Playbook's prompt fill (00785): its stored row, its split and what the step says of it. */

const NOW = Date.parse('2026-12-29T12:00:00Z');
const row = (parts: unknown, over: object = {}) => ({
  run_id: 'r1',
  status: 'ready',
  parts,
  created_at: '2026-12-29T10:00:00Z',
  updated_at: '2026-12-29T11:59:00Z',
  ...over,
});
const part = (source: string, state: string, ids: string[] = [], want = 10) => ({
  source,
  state,
  ids,
  want,
});

describe('parsePromptFill', () => {
  it('reads the parts it knows, and nothing from another shape', () => {
    expect(parsePromptFill(null)).toBeNull();
    expect(parsePromptFill(row('x'))).toBeNull();
    const fill = parsePromptFill(
      row([part('keywords', 'ready', ['a', 'b']), part('web', 'ready'), part('own', 'odd'), null]),
      NOW,
    )!;
    expect(fill.parts).toEqual([part('keywords', 'ready', ['a', 'b'])]);
    expect(fill.status).toBe('ready');
  });

  it('stops waiting for a writer that was cut off, keeping what it wrote', () => {
    const parts = [part('keywords', 'writing', ['a']), part('gsc', 'waiting')];
    expect(parsePromptFill(row(parts, { status: 'writing' }), NOW)!.status).toBe('writing');
    const cut = parsePromptFill(
      row(parts, { status: 'writing', updated_at: '2026-12-29T11:40:00Z' }),
      NOW,
    )!;
    expect(cut.status).toBe('ready');
    expect(cut.parts.map((p) => p.state)).toEqual(['ready', 'failed']);
  });

  it('stops promising the later parts after a few days', () => {
    const parts = [part('fanout', 'tomorrow', [], 50)];
    expect(tomorrowCount(parsePromptFill(row(parts), NOW)!)).toBe(50);
    const old = parsePromptFill(row(parts, { created_at: '2026-12-20T10:00:00Z' }), NOW)!;
    expect(fillNote(old)).toBeNull();
  });
});

describe('fillNote', () => {
  it('says the list is written, ready to review, or coming tomorrow, in that order', () => {
    const parts = [part('keywords', 'ready', ['a', 'b']), part('fanout', 'tomorrow', [], 50)];
    expect(fillNote(null)).toBeNull();
    expect(fillNote(parsePromptFill(row(parts, { status: 'writing' }), NOW))).toEqual({
      state: 'writing',
      count: 0,
    });
    const fill = parsePromptFill(row(parts), NOW)!;
    expect(fillNote(fill)).toEqual({ state: 'ready', count: 2 });
    // Decided on in the Suggestions tab.
    expect(fillNote(openFill(fill, new Set(['b'])))).toEqual({ state: 'ready', count: 1 });
    expect(fillNote(openFill(fill, new Set()))).toEqual({ state: 'tomorrow', count: 50 });
  });
});

describe('the split', () => {
  const share = (source: FillSource, count: number, most: number | null = null): FillShare => ({
    source,
    count,
    most,
    state: 'ready',
  });
  const split = [share('keywords', 60), share('own', 30), share('gsc', 10, 12)];
  const counts = (s: FillShare[]) => s.map((x) => x.count);

  it('takes from the largest source not set by hand, the total kept', () => {
    expect(counts(changeSplit(split, 'own', 5, new Set(['own'])))).toEqual([55, 35, 10]);
    expect(counts(changeSplit(split, 'own', 5, new Set(['own', 'keywords'])))).toEqual([60, 35, 5]);
    expect(counts(changeSplit(split, 'own', -5, new Set(['own'])))).toEqual([65, 25, 10]);
  });

  it('gives no source more than it has, and none less than nothing', () => {
    expect(counts(changeSplit(split, 'gsc', 5, new Set(['gsc'])))).toEqual([58, 30, 12]);
    expect(counts(changeSplit(split, 'gsc', -50, new Set(['gsc'])))).toEqual([70, 30, 0]);
    const closed: FillShare = { ...share('fanout', 0, 0), state: 'closed' };
    expect(counts(changeSplit([share('own', 5), closed], 'own', -5, new Set()))).toEqual([5, 0]);
  });

  it('gives the own list’s unused slots to keywords', () => {
    expect(counts(withOwnList(split, 12))).toEqual([78, 12, 10]);
    expect(counts(withOwnList(split, 0))).toEqual([90, 0, 10]);
    expect(counts(withOwnList(split, 99))).toEqual([60, 30, 10]);
  });
});
