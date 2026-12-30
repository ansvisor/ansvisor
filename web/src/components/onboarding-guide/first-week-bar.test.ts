import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

/** The bar goes behind an open window by a class that names the window's overlay. */
describe('the first-week bar under a window', () => {
  it('names the overlay every dialog renders', () => {
    const bar = readFileSync('src/components/onboarding-guide/first-week.tsx', 'utf8');
    const dialog = readFileSync('src/components/ui/dialog.tsx', 'utf8');
    expect(bar).toContain('[body:has([data-slot=dialog-overlay])_&]:z-auto');
    expect(dialog).toContain('data-slot="dialog-overlay"');
  });
});
