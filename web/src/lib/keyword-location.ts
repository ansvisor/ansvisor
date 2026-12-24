/**
 * The country a prompt's Google searches were read for: its volume row's
 * DataForSEO location code, back to the brand's region
 * (server/src/lib/dataforseo-codes.js, REGION_TO_LOCATION_CODE). A brand whose
 * region isn't one of these has its searches read worldwide.
 */
const LOCATION_REGION: ReadonlyMap<number, string> = new Map([
  [2840, 'US'],
  [2826, 'GB'],
  [2124, 'CA'],
  [2036, 'AU'],
  [2276, 'DE'],
  [2250, 'FR'],
  [2380, 'IT'],
  [2724, 'ES'],
  [2528, 'NL'],
  [2752, 'SE'],
  [2756, 'CH'],
  [2792, 'TR'],
  [2392, 'JP'],
  [2076, 'BR'],
  [2356, 'IN'],
  [2410, 'KR'],
  [2484, 'MX'],
  [2702, 'SG'],
  [2784, 'AE'],
]);

/** The region code of a DataForSEO location code; null: worldwide, or one this app doesn't send. */
export function keywordRegion(locationCode: number | null | undefined): string | null {
  return locationCode == null ? null : (LOCATION_REGION.get(Number(locationCode)) ?? null);
}
