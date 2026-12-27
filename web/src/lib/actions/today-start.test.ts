// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/** Today's first reads in one call: each part starts at once, none waiting for another. */

const reads = vi.hoisted(() => ({
  getTodayOverview: vi.fn(),
  getTodayStanding: vi.fn(),
  getTodayChanges: vi.fn(),
  getTodayFocus: vi.fn(),
  getTodayWaiting: vi.fn(),
  getGettingStarted: vi.fn(),
  readUserBrandState: vi.fn(),
  getPlaybook: vi.fn(),
  getTodayDataStatus: vi.fn(),
}));
vi.mock('@/lib/actions/today', () => reads);
vi.mock('@/lib/actions/today-changes', () => reads);
vi.mock('@/lib/actions/today-focus', () => reads);
vi.mock('@/lib/actions/today-waiting', () => reads);
vi.mock('@/lib/actions/getting-started', () => reads);
vi.mock('@/lib/actions/user-brand-state', () => reads);
vi.mock('@/lib/actions/playbooks', () => reads);
vi.mock('@/lib/actions/today-data-status', () => reads);
// The Revenue ledger's read (AI Revenue Ledger PR 5), for yesterday's revenue line.
const ledger = vi.hoisted(() => ({ getTrafficLedger: vi.fn() }));
vi.mock('@/lib/actions/traffic', () => ledger);

const { getTodayStart } = await import('./today-start');
const { parseAiLedger } = await import('@/lib/ai-ledger');

const SEEN = '2026-11-13T08:00:00.000Z';
const PARTS = [
  reads.getTodayStanding,
  reads.getTodayChanges,
  reads.getTodayFocus,
  reads.getTodayWaiting,
  reads.getGettingStarted,
  reads.getTodayDataStatus,
];
const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

beforeEach(() => {
  vi.clearAllMocks();
  reads.readUserBrandState.mockResolvedValue({ navSeen: { today: SEEN }, focus: [], hidden: {} });
  // No part ever answers: each must start without waiting for another.
  for (const read of PARTS) read.mockReturnValue(new Promise(() => {}));
  reads.getPlaybook.mockReturnValue(new Promise(() => {}));
  ledger.getTrafficLedger.mockReturnValue(new Promise(() => {}));
});

describe('getTodayStart', () => {
  it('starts every part of the normal day together once the overview is in', async () => {
    reads.getTodayOverview.mockResolvedValue({ zone: 'UTC', lastRunAt: '2026-11-14T05:00:00Z' });
    await getTodayStart('b1', 'Europe/Istanbul', ['ads'], false);
    await flush();
    expect(reads.getTodayOverview).toHaveBeenCalledWith('b1', 'Europe/Istanbul');
    expect(reads.getTodayStanding).toHaveBeenCalledWith('b1');
    expect(reads.getTodayChanges).toHaveBeenCalledWith('b1', SEEN, ['ads'], null);
    expect(reads.getTodayFocus).toHaveBeenCalledWith('b1', SEEN);
    expect(reads.getTodayWaiting).toHaveBeenCalledWith('b1', 'Europe/Istanbul');
    expect(reads.getGettingStarted).toHaveBeenCalledWith('b1');
    expect(reads.getPlaybook).toHaveBeenCalledWith('b1');
    expect(reads.getTodayDataStatus).toHaveBeenCalledWith('b1');
    expect(ledger.getTrafficLedger).toHaveBeenCalledTimes(1);
  });

  it('reads neither the changes nor the setup steps for the page, which shows neither', async () => {
    reads.getTodayOverview.mockResolvedValue({ zone: 'UTC', lastRunAt: '2026-11-14T05:00:00Z' });
    const start = await getTodayStart('b1', null, null, false);
    await expect(start.changes).resolves.toBeNull();
    await expect(start.setup).resolves.toBeNull();
    expect(reads.getTodayChanges).not.toHaveBeenCalled();
    expect(reads.getGettingStarted).not.toHaveBeenCalled();
    expect(reads.getTodayFocus).toHaveBeenCalledWith('b1', SEEN);
    expect(reads.getTodayStanding).toHaveBeenCalledWith('b1');
  });

  it("reads none of the normal day's parts on a brand's first day", async () => {
    reads.getTodayOverview.mockResolvedValue({ zone: 'UTC', lastRunAt: null });
    const start = await getTodayStart('b1', null, [], false);
    await expect(start.focus).resolves.toBeNull();
    await expect(start.waiting).resolves.toBeNull();
    for (const read of PARTS) expect(read).not.toHaveBeenCalled();
    await expect(start.revenue).resolves.toBeNull();
    expect(ledger.getTrafficLedger).not.toHaveBeenCalled();
    // The playbook's next step leads the first day too.
    expect(reads.getPlaybook).toHaveBeenCalledWith('b1');
  });

  it('reads only the focus after the plan ended, without waiting for the overview', async () => {
    reads.getTodayOverview.mockReturnValue(new Promise(() => {}));
    const start = await getTodayStart('b1', null, [], true);
    await expect(start.standing).resolves.toBeNull();
    expect(reads.getTodayFocus).toHaveBeenCalledWith('b1', SEEN);
    expect(reads.getTodayWaiting).not.toHaveBeenCalled();
    await expect(start.playbook).resolves.toBeNull();
  });

  it('reads the normal day when the overview failed, as the page then shows it', async () => {
    reads.getTodayOverview.mockRejectedValue(new Error('down'));
    const start = await getTodayStart('b1', null, [], false);
    await expect(start.overview).rejects.toThrow('down');
    await flush();
    for (const read of PARTS) expect(read).toHaveBeenCalledTimes(1);
  });

  describe("yesterday's revenue", () => {
    const ORDERS = parseAiLedger({
      counts: { order: 3 },
      totals: { orders: { count: 3, revenue: [{ currency: 'TRY', count: 3, amount: 5630 }] } },
    });

    beforeEach(() => {
      vi.useFakeTimers({ toFake: ['Date'] });
      // 01:30 on 13 Dec in Istanbul, still 12 Dec in UTC.
      vi.setSystemTime(new Date('2026-12-12T22:30:00Z'));
    });
    afterEach(() => vi.useRealTimers());

    it("reads the ledger's totals for yesterday on the person's clock, as AI Traffic reads that day", async () => {
      reads.getTodayOverview.mockResolvedValue({ zone: 'Europe/Istanbul', lastRunAt: SEEN });
      ledger.getTrafficLedger.mockResolvedValue(ORDERS);
      const start = await getTodayStart('b1', 'UTC', [], false);
      await expect(start.revenue).resolves.toMatchObject({
        day: '2026-12-12',
        orders: { count: 3, money: { currency: 'TRY', amount: 5630 } },
      });
      expect(ledger.getTrafficLedger).toHaveBeenCalledWith(
        'b1',
        { dateFrom: '2026-12-12T00:00:00.000Z', dateTo: '2026-12-12' },
        { limit: 0 },
      );
    });

    it("takes the browser's zone when the overview failed", async () => {
      reads.getTodayOverview.mockRejectedValue(new Error('down'));
      ledger.getTrafficLedger.mockResolvedValue(ORDERS);
      const start = await getTodayStart('b1', 'UTC', [], false);
      await expect(start.revenue).resolves.toMatchObject({ day: '2026-12-11' });
    });

    it('is nothing when yesterday has nothing in the ledger', async () => {
      reads.getTodayOverview.mockResolvedValue({ zone: 'UTC', lastRunAt: SEEN });
      ledger.getTrafficLedger.mockResolvedValue(parseAiLedger({ counts: {}, totals: {} }));
      const start = await getTodayStart('b1', null, [], false);
      await expect(start.revenue).resolves.toBeNull();
    });
  });
});
