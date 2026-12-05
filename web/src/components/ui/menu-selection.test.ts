import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// Mockup idea 14: the item you're on in a menu, a select or a search list is
// warm, like the sidebar's open page: a thin gold frame and a light from the
// start, no grey fill.
const read = (file: string) => readFileSync(join(__dirname, file), 'utf8');

describe('menus, selects and search lists mark the item you are on in the menu’s cream, framed in gold', () => {
  it.each([
    ['dropdown-menu.tsx', 'focus:', 4],
    ['select.tsx', 'focus:', 1],
    ['combobox.tsx', 'data-highlighted:', 1],
  ])('%s', (file, variant, count) => {
    const source = read(file);
    expect(
      source.match(new RegExp(`${variant.replace(/[[\]]/g, '\\$&')}bg-sidebar-accent\\b`, 'g'))
        ?.length,
    ).toBeGreaterThanOrEqual(count);
    // Never the yellow light: it read too yellow on a row (owner, 5 Dec 2026).
    expect(source).not.toContain('gold-glow');
    expect(source).toContain(`${variant}shadow-[inset_0_0_0_1px_rgb(201_154_69/55%)]`);
    expect(source).not.toMatch(/(focus|data-highlighted|data-open|data-popup-open):bg-accent\b/);
  });

  it('a destructive item keeps its red tint, not the gold', () => {
    expect(read('dropdown-menu.tsx')).toContain(
      'not-data-[variant=destructive]:focus:bg-sidebar-accent',
    );
  });
});
