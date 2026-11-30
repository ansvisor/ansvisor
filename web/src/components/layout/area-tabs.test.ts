import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { AREA_TABS, areaTabClass } from './area-tabs';

const read = (file: string) => readFileSync(path.join(__dirname, '..', '..', file), 'utf8');

describe('the area tab style', () => {
  it('has no frame or underline, and fills the tab shown softly', () => {
    expect(AREA_TABS).not.toMatch(/border/);
    expect(areaTabClass(true)).toMatch(/\bbg-muted\b/);
    expect(areaTabClass(true)).toMatch(/\btext-foreground\b/);
    expect(areaTabClass(true)).not.toMatch(/border-b/);
    expect(areaTabClass(false)).toMatch(/\btext-muted-foreground\b/);
    expect(areaTabClass(false)).not.toMatch(/(^|\s)bg-muted(\s|$)/);
  });

  it('is the one style of every area’s tabs', () => {
    for (const file of [
      'components/layout/section-tabs.tsx',
      'components/action-center/action-center-tabs.tsx',
      'components/brand-visibility/tabs.tsx',
    ]) {
      expect(read(file), file).toMatch(/areaTabClass\(/);
    }
    // Prompts' in-page tabs: the TabsList variant drawn from the same look.
    expect(read('app/[locale]/(dashboard)/dashboard/prompts/page.tsx')).toMatch(
      /<TabsList variant="area"/,
    );
  });
});
