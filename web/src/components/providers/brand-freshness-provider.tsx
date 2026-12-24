'use client';

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { useFormatter, useTranslations } from 'next-intl';
import {
  brandFreshness,
  FRESH,
  type BrandFreshness,
  type FreshnessWindow,
} from '@/lib/brand-freshness';
import { getTrackingWindow } from '@/lib/visibility-reads';
import { useBrandStore } from '@/stores/use-brand-store';

/** How often the brand's run window is read again on pages that don't read it themselves. */
export const FRESHNESS_POLL_MS = 10 * 60_000;

interface FreshnessContextValue {
  freshness: BrandFreshness;
  /** A run window read for a brand elsewhere (Visibility's run line): kept, not read twice. */
  report: (brandId: string, window: FreshnessWindow) => void;
}

const FreshnessContext = createContext<FreshnessContextValue>({
  freshness: FRESH,
  report: () => {},
});

/**
 * Whether the brand on screen has current figures (lib/brand-freshness), for
 * every page under the dashboard: read once for the brand from its run
 * window, again every ten minutes, and whenever Visibility's run line reads
 * it. Paused counts at once, from the brand list; the day of its last data
 * follows. The demo brand, whose figures are samples, is never stale.
 */
export function BrandFreshnessProvider({ children }: { children: ReactNode }) {
  const loaded = useBrandStore((s) => s.loaded);
  const brand = useBrandStore((s) => s.brands.find((b) => b.id === s.activeBrandId) ?? null);
  const brandId = loaded && brand && !brand.isDemo ? brand.id : null;
  const paused = brand?.isActive === false;
  const [read, setRead] = useState<{ brandId: string; window: FreshnessWindow } | null>(null);

  const report = useCallback((forBrand: string, runWindow: FreshnessWindow) => {
    setRead((prev) =>
      prev &&
      prev.brandId === forBrand &&
      prev.window.lastRunAt === runWindow.lastRunAt &&
      prev.window.anchored?.dateTo === runWindow.anchored?.dateTo
        ? prev
        : {
            brandId: forBrand,
            window: {
              lastRunAt: runWindow.lastRunAt,
              anchored: runWindow.anchored
                ? { dateFrom: runWindow.anchored.dateFrom, dateTo: runWindow.anchored.dateTo }
                : null,
            },
          },
    );
  }, []);

  // Read again when the brand changes, or is paused or resumed.
  useEffect(() => {
    if (!brandId) return;
    let cancelled = false;
    const tick = () =>
      getTrackingWindow(brandId).then(
        (runWindow) => {
          if (!cancelled) report(brandId, runWindow);
        },
        // A failed read decides nothing: the figures show as they are.
        () => {},
      );
    void tick();
    const id = setInterval(tick, FRESHNESS_POLL_MS);
    return () => {
      cancelled = true;
      clearInterval(id);
    };
  }, [brandId, paused, report]);

  const runWindow = brandId && read?.brandId === brandId ? read.window : null;
  const freshness = useMemo(
    () => (brandId ? brandFreshness(paused, runWindow) : FRESH),
    [brandId, paused, runWindow],
  );
  const value = useMemo(() => ({ freshness, report }), [freshness, report]);
  return <FreshnessContext.Provider value={value}>{children}</FreshnessContext.Provider>;
}

/** The brand on screen's freshness; current (FRESH) outside the provider. */
export function useBrandFreshness(): BrandFreshness {
  return useContext(FreshnessContext).freshness;
}

/** Hands a run window read for a brand to the provider (Visibility's run line). */
export function useReportFreshness(): FreshnessContextValue['report'] {
  return useContext(FreshnessContext).report;
}

/** The day of the brand's last data, short ("Oct 8"), or null when it isn't stale or isn't known. */
export function useStaleDay(): string | null {
  const { stale, lastDataAt } = useBrandFreshness();
  const format = useFormatter();
  if (!stale || !lastDataAt) return null;
  return format.dateTime(new Date(lastDataAt), { month: 'short', day: 'numeric' });
}

/**
 * The 24h range's label for a stale brand, its last data's day ("Last data:
 * Oct 8"), for the date range control; undefined while the brand is current.
 */
export function useStaleRangeLabel(): string | undefined {
  const t = useTranslations('brandFreshness');
  const day = useStaleDay();
  return day ? t('rangeChip', { date: day }) : undefined;
}
