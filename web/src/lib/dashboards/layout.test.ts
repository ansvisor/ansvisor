import { describe, expect, it } from 'vitest';
import {
  addWidget,
  inLayoutOrder,
  moveWidget,
  moveWidgetTo,
  packLayout,
  removeWidget,
  resizeWidget,
} from './layout';
import { MAX_WIDGETS, templateWidgets, widgetsSchema, type DashboardWidget } from './schema';

const ids = (ws: DashboardWidget[]) => inLayoutOrder(ws).map((w) => w.id);
const at = (ws: DashboardWidget[]) => inLayoutOrder(ws).map((w) => [w.id, w.x, w.y]);

describe('the layout', () => {
  it('packs widgets left to right, a new row when one does not fit', () => {
    const board = templateWidgets('board');
    expect(at(packLayout(inLayoutOrder(board)))).toEqual(at(board));
  });

  it('moves a widget one place, and keeps the layout valid', () => {
    const board = templateWidgets('board');
    const moved = moveWidget(board, 'kpi-1', 1);
    expect(ids(moved).slice(0, 2)).toEqual(['kpi-2', 'kpi-1']);
    expect(moveWidget(board, 'kpi-1', -1)).toBe(board);
    expect(widgetsSchema.safeParse(moved).success).toBe(true);
  });

  it('drops a widget in another one’s place', () => {
    const board = templateWidgets('board');
    const moved = moveWidgetTo(board, 'traffic', 'kpi-1');
    expect(ids(moved)[0]).toBe('traffic');
    expect(at(moved)[0]).toEqual(['traffic', 0, 0]);
    // Half width: the first KPI fits beside it, the second KPI starts the next row.
    expect(at(moved).slice(1, 3)).toEqual([
      ['kpi-1', 6, 0],
      ['kpi-2', 0, 4],
    ]);
  });

  it('resizes and removes, closing the gap', () => {
    const board = templateWidgets('board');
    const wide = resizeWidget(board, 'kpi-1', 12);
    expect(at(wide).slice(0, 2)).toEqual([
      ['kpi-1', 0, 0],
      ['kpi-2', 0, 2],
    ]);
    const fewer = removeWidget(board, 'kpi-1');
    expect(at(fewer)[0]).toEqual(['kpi-2', 0, 0]);
    expect(fewer).toHaveLength(board.length - 1);
  });

  it('adds a widget with a fresh id, and none past the limit', () => {
    const board = templateWidgets('board');
    const more = addWidget(addWidget(board, 'kpi'), 'kpi');
    expect(ids(more).slice(-2)).toEqual(['kpi-4', 'kpi-5']);
    expect(widgetsSchema.safeParse(more).success).toBe(true);
    let full: DashboardWidget[] = [];
    for (let i = 0; i < MAX_WIDGETS + 2; i++) full = addWidget(full, 'note');
    expect(full).toHaveLength(MAX_WIDGETS);
    expect(widgetsSchema.safeParse(full).success).toBe(true);
  });
});
