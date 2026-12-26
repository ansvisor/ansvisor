import { PLATFORM_FALLBACK_COLOR, getPlatformColor } from '@/lib/platform-colors';
import { OTHER_PLATFORM } from '@/lib/traffic-ai-value';
import { getPlatformName } from '@/lib/traffic-platforms';

/**
 * The AI Traffic charts' colors and labels, apart from the charts (_charts.tsx):
 * the page and its lists use them too, and would bring the chart library with
 * the page's first download.
 */

/**
 * The product's platform palette (`@/lib/platform-colors`), shared with the
 * Prompts › Insights chart so a platform has one color on both pages. Every
 * key on the AI source list needs a color there (traffic-platforms.test.ts
 * checks).
 */
export function getColor(platform: string): string {
  return getPlatformColor(platform);
}

/**
 * Options of the platform filter, with an empty-valued "all" option first. Base UI's Select can only
 * show the label of the picked option in its trigger when it is given the options as `items`;
 * without them the trigger shows the raw value, the platform's domain (for example `chatgpt.com`).
 */
export function getPlatformFilterItems(
  platforms: string[],
  allLabel: string,
): { value: string; label: string }[] {
  return [
    { value: '', label: allLabel },
    ...platforms.map((platform) => ({ value: platform, label: getPlatformName(platform) })),
  ];
}

/**
 * A trend bucket's label. A day reads "Oct 12", in UTC because the day
 * buckets are UTC days. An hour (the 24-hour range, AT-017) reads "13:00" on
 * the axis and "Oct 17, 13:00" in the tooltip, in the member's own time zone.
 * In the interface language (`locale`, an Intl locale), never the browser's
 * (F7); en-US when not given.
 */
export function formatTrafficBucketDate(
  value: string,
  {
    withDay = false,
    timeZone,
    locale = 'en-US',
  }: { withDay?: boolean; timeZone?: string; locale?: string } = {},
): string {
  const date = new Date(value);
  if (!value.includes('T')) {
    return date.toLocaleDateString(locale, { month: 'short', day: 'numeric', timeZone: 'UTC' });
  }
  const hour = date.toLocaleTimeString(locale, {
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
    timeZone,
  });
  if (!withDay) return hour;
  return `${date.toLocaleDateString(locale, { month: 'short', day: 'numeric', timeZone })}, ${hour}`;
}

/** An assistant's color on the page's palette; Other in the palette's grey. */
export function assistantColor(platform: string): string {
  return platform === OTHER_PLATFORM ? PLATFORM_FALLBACK_COLOR : getColor(platform);
}
