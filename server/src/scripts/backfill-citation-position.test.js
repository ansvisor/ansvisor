import { describe, expect, it, vi } from 'vitest';

vi.mock('../config/supabase.js', () => ({ default: {} }));

const { parseArgs, positionUpdate } = await import('./backfill-citation-position.js');

describe('backfill-citation-position', () => {
  it('reads its flags', () => {
    expect(parseArgs([])).toEqual({ dryRun: false, brand: null, since: null });
    expect(parseArgs(['--dry-run', '--brand', 'b1', '--since', '2026-10-01'])).toEqual({
      dryRun: true,
      brand: 'b1',
      since: '2026-10-01',
    });
    expect(() => parseArgs(['--since', 'last week'])).toThrow();
  });

  it("writes the rank of the brand's first source, or nothing", () => {
    const row = {
      citations: [
        { url: 'https://a.com/1' },
        { url: 'https://a.com/1/' },
        { url: 'https://acme.com' },
      ],
    };
    expect(positionUpdate(row, ['acme.com'])).toEqual({ citation_position: 2 });
    expect(positionUpdate(row, ['other.com'])).toBeNull();
    expect(positionUpdate({ citations: null }, ['acme.com'])).toBeNull();
  });
});
