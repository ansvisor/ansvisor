import { describe, expect, it } from 'vitest';
import type { ActionItem } from '@/lib/actions/action-center';
import {
  BOARD_COLUMNS,
  BOARD_COMPLETED_DAYS,
  boardColumns,
  isInReview,
  isSuggested,
  nextBoardStatus,
} from './board';

/**
 * The Actions tab's Board (development plan, item 02): the statuses the list
 * already has as columns, each by the Priority Score, with no new status.
 */

const NOW = new Date('2026-12-08T12:00:00Z');

const action = (id: string, extra: Partial<ActionItem> = {}): ActionItem => ({
  id,
  actionNo: 1,
  category: 'recover',
  kind: 'recover_visibility',
  impact: 'high',
  status: 'new',
  payload: {},
  kpiKeys: [],
  assignee: null,
  dueDate: null,
  createdAt: '2026-12-01T09:00:00Z',
  updatedAt: '2026-12-01T09:00:00Z',
  taskTotal: 0,
  taskCompleted: 0,
  signalCount: 0,
  priorityScore: 50,
  priorityLevel: 'medium',
  priorityReason: null,
  ...extra,
});

const ids = (list: ActionItem[]) => list.map((a) => a.id);
const accepted = { acceptedAt: '2026-12-02T09:00:00Z' };

describe('boardColumns', () => {
  it('puts each action in its status’s column, highest priority first, unscored last', () => {
    const columns = boardColumns(
      [
        action('n-low', { ...accepted, priorityScore: 40 }),
        action('n-unscored', { ...accepted, priorityScore: null, priorityLevel: null }),
        action('n-high', { ...accepted, priorityScore: 92, priorityLevel: 'critical' }),
        action('p1', { status: 'in_progress', priorityScore: 70 }),
        action('h1', { status: 'on_hold' }),
      ],
      NOW,
    );
    expect(Object.keys(columns)).toEqual([...BOARD_COLUMNS]);
    expect(ids(columns.new)).toEqual(['n-high', 'n-low', 'n-unscored']);
    expect(ids(columns.in_progress)).toEqual(['p1']);
    expect(ids(columns.on_hold)).toEqual(['h1']);
    expect(columns.completed).toEqual([]);
    expect(columns.suggested).toEqual([]);
  });

  it('keeps the New actions no one has taken on in Suggested, the rest in To do', () => {
    const columns = boardColumns(
      [
        action('nightly'),
        action('accepted', accepted),
        action('assigned', {
          assignee: { id: 'u1', fullName: 'Ece', email: null, avatarUrl: null },
        }),
        action('sent', { kind: 'audit_page' }),
      ],
      NOW,
    );
    expect(ids(columns.suggested)).toEqual(['nightly']);
    expect(ids(columns.new).sort()).toEqual(['accepted', 'assigned', 'sent']);
  });

  it('keeps the last 30 days’ completed actions, latest first, and leaves out dismissed and replaced ones', () => {
    const day = (n: number) => new Date(NOW.getTime() - n * 86_400_000).toISOString();
    const columns = boardColumns(
      [
        action('done-2', { status: 'completed', updatedAt: day(2) }),
        action('done-1', { status: 'completed', updatedAt: day(1) }),
        action('done-old', { status: 'completed', updatedAt: day(BOARD_COMPLETED_DAYS + 1) }),
        action('replaced', { status: 'completed', updatedAt: day(1), replaced: true }),
        action('dismissed', { status: 'dismissed', updatedAt: day(1) }),
      ],
      NOW,
    );
    expect(ids(columns.completed)).toEqual(['done-1', 'done-2']);
    expect(Object.values(columns).flat()).toHaveLength(2);
  });
});

describe('nextBoardStatus', () => {
  it('starts New, finishes In Progress, resumes On Hold, and leaves the closed alone', () => {
    expect(nextBoardStatus('new')).toBe('in_progress');
    expect(nextBoardStatus('in_progress')).toBe('completed');
    expect(nextBoardStatus('on_hold')).toBe('in_progress');
    expect(nextBoardStatus('completed')).toBeNull();
    expect(nextBoardStatus('dismissed')).toBeNull();
  });
});

describe('isInReview', () => {
  const facts = {
    taskWaiting: false,
    taskFailed: false,
    agentRun: null,
    writingTasks: false,
    draftWriting: false,
    draftInReview: false,
    publishFailed: false,
    measuredAt: null,
  };

  it('is an open action with a task or draft waiting for approval', () => {
    expect(isInReview(action('a', { dotFacts: { ...facts, taskWaiting: true } }))).toBe(true);
    expect(isInReview(action('a', { dotFacts: { ...facts, draftInReview: true } }))).toBe(true);
    expect(isInReview(action('a', { dotFacts: facts }))).toBe(false);
    expect(isInReview(action('a'))).toBe(false);
    expect(
      isInReview(action('a', { status: 'completed', dotFacts: { ...facts, taskWaiting: true } })),
    ).toBe(false);
  });
});

describe('isSuggested', () => {
  it('is a New action no one accepted, no one has and no person sent', () => {
    expect(isSuggested(action('a'))).toBe(true);
    expect(isSuggested(action('a', accepted))).toBe(false);
    expect(isSuggested(action('a', { status: 'in_progress' }))).toBe(false);
    expect(isSuggested(action('a', { kind: 'chat_finding' }))).toBe(false);
    expect(isSuggested(action('a', { kind: 'business_hub_setup' }))).toBe(true);
  });
});
