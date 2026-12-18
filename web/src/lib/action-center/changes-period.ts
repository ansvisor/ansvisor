import { isChangePeriod, type ChangePeriod } from '@/lib/action-center/since';

/**
 * The period Today's changes were last read over on a brand (Yesterday, 7
 * days, 30 days), kept in this browser as the Actions list keeps its last
 * visit. Nothing kept, or storage unavailable (private mode), reads as null:
 * Today then opens on the brand's default.
 */

const periodKey = (brandId: string) => `aeo:today-changes-period:${brandId}`;

export function readChangesPeriod(brandId: string): ChangePeriod | null {
  try {
    const kept = localStorage.getItem(periodKey(brandId));
    return isChangePeriod(kept) ? kept : null;
  } catch {
    return null;
  }
}

export function writeChangesPeriod(brandId: string, period: ChangePeriod): void {
  try {
    localStorage.setItem(periodKey(brandId), period);
  } catch {
    // Not kept: the next visit opens on the brand's default.
  }
}
