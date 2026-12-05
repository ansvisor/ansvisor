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
    expect(html).toContain('hover:bg-[linear-gradient(90deg,var(--gold-glow),transparent_70%)]');
    expect(html).toContain(
      'data-[state=selected]:[&amp;&gt;*:first-child]:shadow-[inset_2px_0_0_var(--gold)]',
    );
    expect(html).not.toContain('hover:bg-muted/50');
  });
});
