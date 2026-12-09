import { describe, expect, it } from 'vitest';
import type { AuditedPage } from '@/lib/actions/audits';
import {
  appendAuditBoardPage,
  auditBoardColumn,
  auditBoardRereadLimit,
  moveAuditBoardCard,
  parseAuditPageView,
  type AuditBoardColumns,
} from './page-board';

const page = (key: string, day: number, over: Partial<AuditedPage> = {}): AuditedPage =>
  ({
    key,
    host: 'acme.com',
    path: `/${key}`,
    url: `https://acme.com/${key}`,
    auditId: `a-${key}`,
    score: 0.6,
    status: 'needs_work',
    lastAuditedAt: `2026-12-${String(day).padStart(2, '0')}T12:00:00.000Z`,
    issues: 3,
    workStatus: null,
    ...over,
  }) as AuditedPage;

const board = (over: Partial<AuditBoardColumns> = {}): AuditBoardColumns => ({
  none: { items: [], total: 0 },
  todo: { items: [], total: 0 },
  in_progress: { items: [], total: 0 },
  done: { items: [], total: 0 },
  ...over,
});

describe('parseAuditPageView', () => {
  it('opens the Board only when the address asks for it', () => {
    expect(parseAuditPageView('board')).toBe('board');
    expect(parseAuditPageView('list')).toBe('list');
    expect(parseAuditPageView(null)).toBe('list');
    expect(parseAuditPageView('kanban')).toBe('list');
  });
});

describe('auditBoardColumn', () => {
  it('puts a page without a status in the first column', () => {
    expect(auditBoardColumn(null)).toBe('none');
    expect(auditBoardColumn(undefined)).toBe('none');
    expect(auditBoardColumn('in_progress')).toBe('in_progress');
  });
});

describe('auditBoardRereadLimit', () => {
  it('reads again as many cards as shown, in whole pages of 20, at most 100', () => {
    expect(auditBoardRereadLimit(0)).toBe(20);
    expect(auditBoardRereadLimit(20)).toBe(20);
    expect(auditBoardRereadLimit(21)).toBe(40);
    expect(auditBoardRereadLimit(500)).toBe(100);
  });
});

describe('appendAuditBoardPage', () => {
  it('adds the next cards, keeping a page read twice where it was first', () => {
    const read = [page('a', 9), page('b', 8)];
    const next = [page('b', 8), page('c', 7)];
    expect(appendAuditBoardPage(read, next).map((p) => p.key)).toEqual(['a', 'b', 'c']);
  });
});

describe('moveAuditBoardCard', () => {
  it('moves a card to its new column, by its last audit, with both counts following', () => {
    const moved = page('b', 8);
    const columns = board({
      none: { items: [page('a', 9), moved], total: 5 },
      todo: { items: [page('c', 10), page('d', 2)], total: 2 },
    });
    const next = moveAuditBoardCard(columns, moved, 'todo');
    expect(next.none.items.map((p) => p.key)).toEqual(['a']);
    expect(next.none.total).toBe(4);
    expect(next.todo.items.map((p) => p.key)).toEqual(['c', 'b', 'd']);
    expect(next.todo.items[1].workStatus).toBe('todo');
    expect(next.todo.total).toBe(3);
  });

  it('puts an older card after the cards read, and back with no status', () => {
    const moved = page('b', 1, { workStatus: 'done' });
    const columns = board({
      none: { items: [page('a', 9)], total: 1 },
      done: { items: [moved], total: 1 },
    });
    const next = moveAuditBoardCard(columns, moved, null);
    expect(next.none.items.map((p) => p.key)).toEqual(['a', 'b']);
    expect(next.none.items[1].workStatus).toBeNull();
    expect(next.done).toEqual({ items: [], total: 0 });
  });

  it('changes nothing for the column the card is in', () => {
    const moved = page('b', 8, { workStatus: 'todo' });
    const columns = board({ todo: { items: [moved], total: 1 } });
    expect(moveAuditBoardCard(columns, moved, 'todo')).toBe(columns);
  });
});
