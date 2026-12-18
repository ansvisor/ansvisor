import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * The Overview's cards that read on their own sit side by side in one list,
 * each keyed to the brand so a brand switch starts it afresh. Siblings with the
 * same key make React leave old copies behind while the page loads: on 18 Dec
 * 2026 the value cards showed four times after moving here from another page.
 * Each key names its card as well as the brand.
 */
describe('the Overview page', () => {
  it('keys no card by the brand alone', () => {
    const source = readFileSync(join(__dirname, 'page.tsx'), 'utf8');
    expect(source.match(/key=\{brand\.id\}/g) ?? []).toEqual([]);
  });
});
