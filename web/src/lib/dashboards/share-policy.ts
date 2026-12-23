import { z } from 'zod';
import { DASHBOARD_RANGES, type DashboardRange, type DashboardWidget } from './schema';

/**
 * Custom dashboards' public links (#3643, dashboard_share_links in 00665),
 * the parts the browser needs too: where a shared dashboard opens and the
 * date ranges its viewer may pick. The token and its hash stay on the
 * server (share-link.ts).
 */

/** Where a shared dashboard opens: `${SHARE_DASHBOARD_PATH}/<token>`. */
export const SHARE_DASHBOARD_PATH = '/share/dashboard';

/**
 * The ranges the viewer may pick (the owner's limit), and the one the link
 * opens on. Stored as date_policy; `earliest` and `custom` in the column's
 * comment are for later and never set here.
 */
export const datePolicySchema = z
  .object({
    ranges: z.array(z.enum(DASHBOARD_RANGES)).min(1).max(DASHBOARD_RANGES.length),
    initial: z.enum(DASHBOARD_RANGES),
  })
  .strict()
  .refine((p) => new Set(p.ranges).size === p.ranges.length, 'duplicate range')
  .refine((p) => p.ranges.includes(p.initial), 'initial range not allowed');
export type DatePolicy = z.infer<typeof datePolicySchema>;

/** What a link opens on when its stored policy can't be read: 30 days, nothing else. */
const FALLBACK: DatePolicy = { ranges: ['30d'], initial: '30d' };

/** A stored policy, read leniently: anything not valid falls back to 30 days only. */
export function readDatePolicy(value: unknown): DatePolicy {
  const parsed = datePolicySchema.safeParse(
    value && typeof value === 'object'
      ? {
          ranges: (value as { ranges?: unknown }).ranges,
          initial: (value as { initial?: unknown }).initial,
        }
      : value,
  );
  if (!parsed.success) return FALLBACK;
  // In the order the bar shows them.
  return { ...parsed.data, ranges: DASHBOARD_RANGES.filter((r) => parsed.data.ranges.includes(r)) };
}

/** The range a viewer asked for, when the link allows it; else the link's own. */
export function pickRange(policy: DatePolicy, asked: unknown): DashboardRange {
  return (policy.ranges as readonly unknown[]).includes(asked)
    ? (asked as DashboardRange)
    : policy.initial;
}

/**
 * The widgets as a link shows them: a widget whose own filters name no
 * range, or one outside the link's limit, reads the viewer's pick instead,
 * so no widget reads a window the owner didn't allow.
 */
export function sharedWidgets(
  widgets: DashboardWidget[],
  policy: DatePolicy,
  picked: DashboardRange,
): DashboardWidget[] {
  return widgets.map((widget) => {
    if (widget.type === 'note') return widget;
    const own = widget.settings.filters;
    if (!own || (own.range && policy.ranges.includes(own.range))) return widget;
    return {
      ...widget,
      settings: { ...widget.settings, filters: { ...own, range: picked } },
    } as DashboardWidget;
  });
}
