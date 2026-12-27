'use server';

import { getTodayOverview, getTodayStanding, type TodayOverview } from '@/lib/actions/today';
import { getTodayChanges, type TodayChanges } from '@/lib/actions/today-changes';
import { getTodayFocus, type FocusCard } from '@/lib/actions/today-focus';
import { getTodayWaiting, type TodayWaiting } from '@/lib/actions/today-waiting';
import { getTodayDataStatus } from '@/lib/actions/today-data-status';
import { getGettingStarted } from '@/lib/actions/getting-started';
import { getPlaybook, type PlaybookView } from '@/lib/actions/playbooks';
import { readUserBrandState } from '@/lib/actions/user-brand-state';
import { getTrafficLedger } from '@/lib/actions/traffic';
import { readConversionSetup, type ConversionSetup } from '@/lib/conversion-setup';
import { dbClient } from '@/lib/supabase/scoped';
import { effectiveTimeZone } from '@/lib/time-zone';
import { dayWindow, todayRevenueOf, yesterdayIn, type TodayRevenue } from '@/lib/today-revenue';
import type { TodayStanding } from '@/lib/action-center/focus';
import type { TodayDataStatus } from '@/lib/action-center/data-status';
import type { GettingStartedStatus } from '@/lib/getting-started/steps';
import type { UserBrandState } from '@/lib/user-brand-state';

/**
 * Today's reads, each a promise of its own that the page's part waits for.
 * A part the day doesn't show is null: on a brand's first day, the normal
 * day's parts; after the plan ended, all but the focus.
 */
export interface TodayStart {
  overview: Promise<TodayOverview>;
  state: Promise<UserBrandState | null>;
  focus: Promise<FocusCard[] | null>;
  /** The changes since the last visit: for Chat's get_today only (Signals lists them on the page). */
  changes: Promise<TodayChanges | null>;
  waiting: Promise<TodayWaiting | null>;
  /** Getting started's steps: for Chat's get_today only (the playbook's setup phase has them). */
  setup: Promise<GettingStartedStatus | null>;
  standing: Promise<TodayStanding | null>;
  /** The playbook's next steps: on the first day too, its setup steps. */
  playbook: Promise<PlaybookView | null>;
  /** How far the brand's data has come, and the findings watched until then. */
  dataStatus: Promise<TodayDataStatus | null>;
  /** AI visits and whether a way of measuring customers is ready, for the set-up line. */
  conversionSetup: Promise<ConversionSetup | null>;
  /** What AI visitors brought yesterday (the Revenue ledger), for the revenue line; null for nothing. */
  revenue: Promise<TodayRevenue | null>;
}

/**
 * Action Center › Today's first reads, as the signed-in person, in one
 * call. The browser runs Server Actions one at a time, so Today's parts,
 * each asked for on its own, read one after another; here they start
 * together on the server, and each part comes back as soon as it has
 * read. The focus and the changes read from the person's last visit, and
 * the normal day's parts start once the overview says the brand has answers
 * (a failed overview reads them, as the page then shows the normal day).
 * `hidden` is the menu sections the person doesn't see, for the changes and
 * the setup steps Chat reads; null, as the page asks, reads neither. Each part fails on its own, and only its part stays away.
 */
export async function getTodayStart(
  brandId: string,
  browserZone: string | null,
  hidden: string[] | null,
  ended: boolean,
): Promise<TodayStart> {
  const overview = getTodayOverview(brandId, browserZone);
  const state = readUserBrandState(brandId);
  const seenAt = state.then((read) => read?.navSeen.today ?? null);
  const day: Promise<'ended' | 'day1' | 'normal'> = ended
    ? Promise.resolve('ended')
    : overview.then(
        (read) => (read.lastRunAt === null ? 'day1' : 'normal'),
        () => 'normal',
      );
  const on = <T>(days: string[], read: () => Promise<T>): Promise<T | null> =>
    day.then((today) => (days.includes(today) ? read() : null));
  const start: TodayStart = {
    overview,
    state,
    focus: on(['normal', 'ended'], async () => getTodayFocus(brandId, await seenAt)),
    changes: on(hidden ? ['normal'] : [], async () =>
      getTodayChanges(brandId, await seenAt, hidden ?? [], null),
    ),
    waiting: on(['normal'], () => getTodayWaiting(brandId, browserZone)),
    setup: on(hidden ? ['normal'] : [], () => getGettingStarted(brandId)),
    standing: on(['normal'], () => getTodayStanding(brandId)),
    playbook: on(['normal', 'day1'], () => getPlaybook(brandId)),
    dataStatus: on(['normal'], () => getTodayDataStatus(brandId)),
    conversionSetup: on(['normal'], async () => readConversionSetup(await dbClient(), brandId)),
    revenue: on(['normal'], () => readYesterdayRevenue(brandId, overview, browserZone)),
  };
  // Handled from the start: a part that fails before the response takes it
  // is still sent as failed, never an unhandled rejection.
  for (const part of Object.values(start)) (part as Promise<unknown>).catch(() => {});
  return start;
}

/**
 * What AI visitors brought yesterday, on the person's clock, from the
 * Revenue ledger as its tab reads that day (getTrafficLedger: the plan
 * decides HubSpot's deals): its counts and totals only, no records.
 */
async function readYesterdayRevenue(
  brandId: string,
  overview: Promise<TodayOverview>,
  browserZone: string | null,
): Promise<TodayRevenue | null> {
  const zone = await overview.then(
    (read) => read.zone,
    () => effectiveTimeZone(null, browserZone),
  );
  const yesterday = yesterdayIn(zone);
  const ledger = await getTrafficLedger(brandId, dayWindow(yesterday), { limit: 0 });
  return todayRevenueOf(ledger, yesterday);
}
