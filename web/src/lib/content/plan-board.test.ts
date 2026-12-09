import { describe, expect, it } from 'vitest';
import type { PlanDraft, PlanRow } from './plan';
import { PLAN_BOARD_COLUMNS, planBoardColumn, planBoardColumns } from './plan-board';

const draft = (status?: PlanDraft['status']) => ({ id: 'd', status }) as PlanDraft;
const row = (key: string, d: PlanDraft | null) => ({ key, draft: d }) as PlanRow;

describe("the Plan's Board", () => {
  it('has a column for rows not started, then one per step of a draft still being written', () => {
    expect(PLAN_BOARD_COLUMNS).toEqual(['not_started', 'draft', 'in_review', 'ready']);
  });

  it("puts a row in its draft's column, and one with no draft in Not started", () => {
    expect(planBoardColumn(row('a', null))).toBe('not_started');
    expect(planBoardColumn(row('b', draft('draft')))).toBe('draft');
    expect(planBoardColumn(row('c', draft('in_review')))).toBe('in_review');
    expect(planBoardColumn(row('d', draft('ready')))).toBe('ready');
  });

  it('counts a draft whose status was not read as being written, and a published one as ready', () => {
    expect(planBoardColumn(row('a', draft(undefined)))).toBe('draft');
    expect(planBoardColumn(row('b', draft('published')))).toBe('ready');
  });

  it("keeps the Plan's order in each column", () => {
    const columns = planBoardColumns([
      row('1', null),
      row('2', draft('ready')),
      row('3', null),
      row('4', draft('draft')),
      row('5', draft('ready')),
    ]);
    expect(
      Object.fromEntries(Object.entries(columns).map(([k, v]) => [k, v.map((r) => r.key)])),
    ).toEqual({
      not_started: ['1', '3'],
      draft: ['4'],
      in_review: [],
      ready: ['2', '5'],
    });
  });
});
