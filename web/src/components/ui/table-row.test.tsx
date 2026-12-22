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
    // A cream hover; never the yellow light.
    expect(html).toContain('hover:bg-sidebar-accent/55');
    expect(html).not.toContain('gold-glow');
    // Light mode: a faint warm white and a 3px gold edge (owner, 6 Dec 2026).
    expect(html).toContain(
      'data-[state=selected]:bg-[color-mix(in_oklab,var(--gold)_8%,var(--card))]',
    );
    expect(html).toContain(
      'data-[state=selected]:[&amp;&gt;*:first-child]:shadow-[inset_3px_0_0_var(--gold)]',
    );
    // Dark mode keeps its fill and 2px edge.
    expect(html).toContain('dark:data-[state=selected]:bg-sidebar-accent');
    expect(html).toContain(
      'dark:data-[state=selected]:[&amp;&gt;*:first-child]:shadow-[inset_2px_0_0_var(--gold)]',
    );
    expect(html).not.toContain('hover:bg-muted/50');
  });
});
