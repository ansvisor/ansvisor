import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// Mockup idea 14: the item you're on in a menu, a select or a search list is
// warm, like the sidebar's open page: a thin gold frame and a light from the
// start, no grey fill.
const read = (file: string) => readFileSync(join(__dirname, file), 'utf8');

describe('menus, selects and search lists mark the item you are on in gold', () => {
  it.each([
    ['dropdown-menu.tsx', 'focus:', 6],
    ['select.tsx', 'focus:', 1],
    ['combobox.tsx', 'data-highlighted:', 1],
  ])('%s', (file, variant, count) => {
    const source = read(file);
    expect(
      source.match(/\[linear-gradient\(90deg,var\(--gold-glow\),transparent_80%\)\]/g),
    ).toHaveLength(count * 1);
    expect(source).toContain(`${variant}shadow-[inset_0_0_0_1px_rgb(201_154_69/55%)]`);
    expect(source).not.toMatch(/(focus|data-highlighted|data-open|data-popup-open):bg-accent\b/);
  });

  it('a destructive item keeps its red tint, not the gold', () => {
    expect(read('dropdown-menu.tsx')).toContain(
      'not-data-[variant=destructive]:focus:bg-[linear-gradient(',
    );
  });
});
