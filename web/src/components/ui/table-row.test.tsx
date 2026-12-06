import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { TableRow } from './table';

describe('TableRow', () => {
  it('warms from the left on hover, and edges a selected row in gold', () => {
    const html = renderToStaticMarkup(
      <table>
        <tbody>
          <TableRow data-state="selected">
            <td>Row</td>
          </TableRow>
        </tbody>
      </table>,
    );
    // The menu's cream, a hover lighter than the picked row; never the yellow light.
    expect(html).toContain('hover:bg-sidebar-accent/55');
    expect(html).toContain('data-[state=selected]:bg-sidebar-accent');
    expect(html).not.toContain('gold-glow');
    expect(html).toContain(
      'data-[state=selected]:[&amp;&gt;*:first-child]:shadow-[inset_2px_0_0_var(--gold)]',
    );
    expect(html).not.toContain('hover:bg-muted/50');
  });
});
