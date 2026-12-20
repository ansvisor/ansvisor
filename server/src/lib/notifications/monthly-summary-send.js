import supabaseAdmin from '../../config/supabase.js';
import { logger } from '../logger.js';
import { sendEmail } from '../email.js';
import { uiLanguagesOf } from '../i18n.js';
import { readAllRpcRows } from '../rpc-pages.js';
import { emailsOf } from '../pulse/audience.js';
import { competitorRates } from '../pulse/metrics.js';
import { standing } from '../pulse/rivals.js';
import { trackingZoneOf } from '../tracking-schedule.js';
import { hasAnyTraffic } from '../traffic-digest/engine.js';
import { readRevenueWeek } from './ai-revenue-week.js';
import { brandAudience, choosing, ofPayingWorkspaces } from './choices.js';
import { tagLinks } from './email-shell.js';
import { readProven } from './proven-week.js';
import { claimSend, markSent } from './sends.js';
import {
  KIND,
  dueMonth,
  monthRivals,
  renderMonthlySummary,
  sendSubject,
} from './monthly-summary.js';

/**
 * Sends the monthly summary (monthly-summary.js): every hour, each active
 * brand whose 1st it is, from 09:00 in its tracking time zone, gets last
 * month's figures read once, then one e-mail to each person who may see it
 * and has it on (on for Admins, off for others, until they choose; Settings ›
 * Notifications). Once per person, brand and month (notification_sends).
 * A brand with no tracking results in the month sends nothing. Paying
 * workspaces only (ofPayingWorkspaces): not during a free trial.
 *
 * Every figure is read as the app reads it: the visibility score and the
 * leaderboard from the daily rollups (as the Competitors page), AI visits
 * from ai_traffic_merged (as AI Traffic), revenue from the Revenue ledger,
 * and the changes from the impact ledger (as "What Ansvisor did for you").
 */

const emailReady = () => !!process.env.RESEND_API_KEY && !!process.env.RESEND_FROM_EMAIL;

/** A part's read, or null when it fails: the rest of the e-mail still goes. */
async function orNull(read, what, brandId) {
  try {
    return await read();
  } catch (err) {
    logger.warn({ err, brandId }, `[notifications] monthly summary: ${what} left out`);
    return null;
  }
}

/** Every brand anyone may be mailed about: active, and not a demo. */
async function activeBrands() {
  const { data, error } = await readAllRpcRows('brands', (from, to) =>
    supabaseAdmin
      .from('brands')
      .select('id, name, organization_id, tracking_time_zone')
      .eq('is_active', true)
      .eq('is_demo', false)
      .order('id', { ascending: true })
      .range(from, to),
  );
  if (error) throw new Error(`brands: ${error.message}`);
  return data ?? [];
}

/** AI visits in [from, to), as the AI Traffic page counts them. */
async function visitsIn(brandId, from, to) {
  const { data, error } = await supabaseAdmin.rpc('ai_traffic_merged', {
    p_brand_id: brandId,
    p_from: from,
    p_to: new Date(Date.parse(to) - 1000).toISOString(),
    p_to_inclusive: true,
    p_analytics: true,
  });
  if (error) throw new Error(`ai_traffic_merged: ${error.message}`);
  return Number(data?.visits) || 0;
}

/** The month's AI visits and the month before's; "Connect" for a brand that never had any. */
async function readTraffic(brandId, month) {
  const [visits, before] = await Promise.all([
    visitsIn(brandId, month.start, month.end),
    visitsIn(brandId, month.prevStart, month.start),
  ]);
  if (visits > 0 || before > 0) return { visits, before };
  return (await hasAnyTraffic(brandId)) ? { visits: 0, before: 0 } : { connect: true };
}

/** The orders' revenue the Revenue ledger keeps for the month, against the month before; null with none. */
async function readRevenue(brandId, organizationId, month) {
  const revenue = await readRevenueWeek({
    brandId,
    organizationId,
    range: { start: month.start, end: month.end },
  });
  const orders = revenue?.orders;
  if (!orders?.money || !(orders.money.amount > 0)) return null;
  return {
    money: orders.money,
    before: orders.before && 'amount' in orders.before ? orders.before.amount : null,
  };
}

/** The changes shipped in the month: by the team, or automatically, and how many still wait on a verdict. */
async function readShipped(brandId, month) {
  const { data, error } = await supabaseAdmin
    .from('ship_events')
    .select('shipped_by, impact_measurements!impact_measurements_ship_event_id_fkey(outcome)')
    .eq('brand_id', brandId)
    .gte('shipped_at', month.start)
    .lt('shipped_at', month.end)
    .limit(1000);
  if (error) throw new Error(`ship_events: ${error.message}`);
  const rows = data ?? [];
  const outcomeOf = (row) => {
    const m = Array.isArray(row.impact_measurements)
      ? row.impact_measurements[0]
      : row.impact_measurements;
    return m?.outcome ?? 'pending';
  };
  const team = rows.filter((row) => row.shipped_by).length;
  return {
    total: rows.length,
    team,
    automatic: rows.length - team,
    pending: rows.filter((row) => outcomeOf(row) === 'pending').length,
  };
}

/**
 * The brand's month as the e-mail says it (MonthFigures), or null with no
 * tracking results in the month.
 */
export async function readMonthFigures(brand, month) {
  const days = (from, to) => ({ from, to });
  const [cur, prev] = await Promise.all([
    competitorRates(brand.id, null, null, days(month.firstDay, month.lastDay)),
    competitorRates(brand.id, null, null, days(month.prevFirstDay, month.prevLastDay)),
  ]);
  if (!cur.answers) return null;
  const before = prev.answers ? prev : null;
  const [traffic, revenue, proven, shipped] = await Promise.all([
    orNull(() => readTraffic(brand.id, month), 'AI traffic', brand.id),
    orNull(() => readRevenue(brand.id, brand.organization_id, month), 'AI revenue', brand.id),
    orNull(() => readProven(brand.id, month.start, month.end), 'proven changes', brand.id),
    orNull(() => readShipped(brand.id, month), 'shipped changes', brand.id),
  ]);
  return {
    brand: brand.name,
    month,
    score: { now: cur.brandRate, before: before ? before.brandRate : null },
    board: standing(cur, before),
    rivals: monthRivals(cur, prev),
    traffic,
    revenue,
    proven: proven ?? [],
    shipped: shipped ?? { total: 0, automatic: 0, team: 0, pending: 0 },
  };
}

/**
 * Hourly: each brand whose summary is due gets it, once per person and month.
 * @returns {Promise<number>} e-mails sent
 */
export async function sendMonthlySummaries(now = new Date()) {
  if (!emailReady()) return 0;
  const due = (await activeBrands())
    .map((brand) => ({ brand, month: dueMonth(now, trackingZoneOf(brand)) }))
    .filter((entry) => entry.month)
    .map((entry) => ({ ...entry, organizationId: entry.brand.organization_id }));
  if (due.length === 0) return 0;

  let sent = 0;
  for (const { brand, month } of await ofPayingWorkspaces(due)) {
    try {
      const people = choosing(await brandAudience(brand.organization_id, brand.id, KIND), 'on');
      if (people.length === 0) continue;
      const subject = sendSubject(month, brand.id);
      // Already sent to everyone this month: the hours after the first send read nothing.
      const { data: done, error } = await supabaseAdmin
        .from('notification_sends')
        .select('user_id')
        .eq('kind', KIND)
        .eq('subject', subject)
        .in('user_id', people);
      if (error) throw new Error(`notification_sends: ${error.message}`);
      const doneIds = new Set((done ?? []).map((row) => row.user_id));
      const waiting = people.filter((id) => !doneIds.has(id));
      if (waiting.length === 0) continue;

      const figures = await readMonthFigures(brand, month);
      if (!figures) continue;
      const languages = await uiLanguagesOf(waiting);
      for (const id of waiting) {
        try {
          const [address] = await emailsOf([id]);
          if (!address) continue;
          if (!(await claimSend({ kind: KIND, userId: id, brandId: brand.id, subject }))) continue;
          const mail = renderMonthlySummary(figures, languages.get(id));
          if (
            await sendEmail({
              to: [address],
              subject: mail.subject,
              html: tagLinks(mail.html, KIND),
            })
          ) {
            await markSent({ kind: KIND, userId: id, subject });
            sent += 1;
          }
        } catch (err) {
          logger.error({ err, userId: id }, '[notifications] monthly summary failed for a person');
        }
      }
    } catch (err) {
      logger.error(
        { err, brandId: brand.id },
        '[notifications] monthly summary failed for a brand',
      );
    }
  }
  return sent;
}
