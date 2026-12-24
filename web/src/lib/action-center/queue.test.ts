import { describe, expect, it } from 'vitest';
import {
  UP_NEXT_ITEMS,
  actionHref,
  actionSources,
  chipCounts,
  inChip,
  readQueueOrder,
  shownChips,
  upNextIds,
  type UpNextCandidate,
} from './queue';

/** Today's queue (development plan, item 02): sources, chips and Up next, on the server's order. */

describe('actionSources', () => {
  it('reads Lost from a Recover action, and the page from the kind it sent', () => {
    expect(actionSources({ category: 'recover', kind: 'recover_lost_citations' }, false)).toEqual([
      'lost',
    ]);
    expect(actionSources({ category: 'growth', kind: 'content_draft' }, false)).toEqual([
      'content_plan',
    ]);
    expect(actionSources({ category: 'growth', kind: 'content_opportunity' }, false)).toEqual([
      'opportunities',
    ]);
    expect(actionSources({ category: 'growth', kind: 'topic_opportunity' }, false)).toEqual([
      'opportunities',
    ]);
    expect(actionSources({ category: 'fix', kind: 'audit_page' }, false)).toEqual(['site_audit']);
  });

  it('adds Daily suggestion for the Inbox’s pick, and gives the nightly check’s own none', () => {
    expect(actionSources({ category: 'recover', kind: 'audit_page' }, true)).toEqual([
      'lost',
      'site_audit',
      'daily',
    ]);
    expect(actionSources({ category: 'compete', kind: 'close_citation_gap' }, false)).toEqual([]);
  });
});

describe('chips', () => {
  const queue = [
    { sources: ['lost' as const] },
    { sources: ['lost' as const, 'daily' as const] },
    { sources: ['site_audit' as const] },
    { sources: [] },
  ];

  it('counts each chip over the queue, All over every action', () => {
    expect(chipCounts(queue)).toEqual({
      all: 4,
      lost: 2,
      content_plan: 0,
      opportunities: 0,
      site_audit: 1,
      daily: 1,
    });
  });

  it('shows All and the sources with an action, in order; none when no action has a source', () => {
    expect(shownChips(chipCounts(queue))).toEqual(['all', 'lost', 'site_audit', 'daily']);
    expect(shownChips(chipCounts([{ sources: [] }]))).toEqual([]);
  });

  it('keeps an action under All and under each of its sources', () => {
    expect(inChip([], 'all')).toBe(true);
    expect(inChip(['lost', 'daily'], 'daily')).toBe(true);
    expect(inChip(['lost'], 'site_audit')).toBe(false);
  });
});

describe('readQueueOrder', () => {
  it("reads Today's then the Next's ids once each, the pick and the count after them", () => {
    expect(
      readQueueOrder({
        today: [{ id: 'a', suggested: false }, { id: 'b', suggested: true }, { id: 7 }],
        next: [{ id: 'c' }, { id: 'a' }, null],
        more: 4,
      }),
    ).toEqual({ ids: ['a', 'b', 'c'], suggestedId: 'b', more: 4 });
  });

  it('reads anything else as nothing', () => {
    expect(readQueueOrder(null)).toEqual({ ids: [], suggestedId: null, more: 0 });
    expect(readQueueOrder({ today: 'x', more: -2 })).toEqual({
      ids: [],
      suggestedId: null,
      more: 0,
    });
  });
});

describe('upNextIds', () => {
  const candidate = (id: string, over: Partial<UpNextCandidate> = {}): UpNextCandidate => ({
    id,
    kind: 'recover_visibility',
    status: 'new',
    assigneeId: null,
    ...over,
  });

  it('takes the ranking after the focus, as the focus would take it, in its order', () => {
    const actions = new Map(
      [
        candidate('f1'),
        candidate('a'),
        candidate('held', { status: 'on_hold' }),
        candidate('theirs', { assigneeId: 'u2' }),
        candidate('mine', { assigneeId: 'u1', status: 'in_progress' }),
        candidate('reminder', { kind: 'business_hub_numbers' }),
        candidate('skipped'),
        candidate('b'),
      ].map((c) => [c.id, c]),
    );
    expect(
      upNextIds({
        ranking: ['f1', 'a', 'held', 'theirs', 'gone', 'mine', 'reminder', 'skipped', 'b'],
        focusIds: new Set(['f1']),
        actions,
        skipped: new Set(['skipped']),
        userId: 'u1',
      }),
    ).toEqual(['a', 'mine', 'b']);
  });

  it(`lists at most ${UP_NEXT_ITEMS}`, () => {
    const ids = Array.from({ length: 10 }, (_, i) => `x${i}`);
    expect(
      upNextIds({
        ranking: ids,
        focusIds: new Set(),
        actions: new Map(ids.map((id) => [id, candidate(id)])),
        skipped: new Set(),
        userId: 'u1',
      }),
    ).toEqual(ids.slice(0, UP_NEXT_ITEMS));
  });
});

it('opens an action in the Actions list’s drawer', () => {
  expect(actionHref('a b')).toBe('/dashboard/action-center/actions?action=a%20b');
});
