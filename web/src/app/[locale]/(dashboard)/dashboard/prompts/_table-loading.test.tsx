import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { PromptsTableLoading } from './_table-loading';

const html = (board: boolean) =>
  renderToStaticMarkup(<PromptsTableLoading board={board} label="Loading..." />);

describe('PromptsTableLoading', () => {
  it('draws rows in place of a spinner, and says it is loading', () => {
    const table = html(false);
    expect(table).toContain('role="status"');
    expect(table).toContain('Loading...');
    expect(table.match(/h-16/g)).toHaveLength(10);
    expect(table).not.toContain('animate-spin');
  });

  it('draws columns of cards on the Board', () => {
    const board = html(true);
    expect(board).not.toContain('h-16');
    expect(board.match(/h-20/g)).toHaveLength(16);
  });
});
