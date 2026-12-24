import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * getLedgerSetup: what the Revenue ledger's set-up list reads, through the
 * readers Settings and Today already use, each failing on its own.
 */

const BRAND = '33333333-3333-3333-3333-333333333333';
const db = { tag: 'member client' };

const mocks = vi.hoisted(() => ({
  readConversionSetup: vi.fn(),
  getConversionStatus: vi.fn(),
  getThankYouPages: vi.fn(),
}));
vi.mock('@/lib/supabase/scoped', () => ({ dbClient: async () => db }));
vi.mock('@/lib/conversion-setup', () => ({ readConversionSetup: mocks.readConversionSetup }));
vi.mock('@/lib/actions/conversion-status', () => ({
  getConversionStatus: mocks.getConversionStatus,
}));
vi.mock('@/lib/actions/thank-you-pages', () => ({ getThankYouPages: mocks.getThankYouPages }));

const { getLedgerSetup } = await import('./ledger-setup');

const FACTS = {
  firstVisitAt: '2026-12-01T00:00:00Z',
  visits7d: 12,
  sources: { conversions: false, google_analytics: true, hubspot: false, shopify: false },
  ready: true,
};

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, 'error').mockImplementation(() => {});
  mocks.readConversionSetup.mockResolvedValue(FACTS);
  mocks.getConversionStatus.mockResolvedValue({
    tagSeenAt: '2026-12-12T09:00:00Z',
    lastConversion: null,
    conversionCount: 0,
    test: null,
  });
  mocks.getThankYouPages.mockResolvedValue([{ id: 'p1' }, { id: 'p2' }]);
});

describe('getLedgerSetup', () => {
  it('reads the facts with the member’s client, the tag’s status and the thank-you pages', async () => {
    expect(await getLedgerSetup(BRAND)).toEqual({
      facts: FACTS,
      tagSeenAt: '2026-12-12T09:00:00Z',
      thankYouPages: 2,
    });
    expect(mocks.readConversionSetup).toHaveBeenCalledWith(db, BRAND);
    expect(mocks.getConversionStatus).toHaveBeenCalledWith(BRAND);
    expect(mocks.getThankYouPages).toHaveBeenCalledWith(BRAND);
  });

  it('gives each part that fails as null, keeping the others', async () => {
    mocks.getConversionStatus.mockRejectedValue(new Error('timeout'));
    mocks.getThankYouPages.mockRejectedValue(new Error('timeout'));
    expect(await getLedgerSetup(BRAND)).toEqual({
      facts: FACTS,
      tagSeenAt: null,
      thankYouPages: null,
    });
    mocks.readConversionSetup.mockResolvedValue(null);
    expect((await getLedgerSetup(BRAND)).facts).toBeNull();
  });

  it('reads nothing for an id that isn’t one', async () => {
    expect(await getLedgerSetup('nope')).toEqual({
      facts: null,
      tagSeenAt: null,
      thankYouPages: null,
    });
    expect(mocks.readConversionSetup).not.toHaveBeenCalled();
  });
});
