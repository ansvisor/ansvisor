/**
 * Tracking health, for Ansvisor staff (scale plan PR 13, 00632): whether
 * each brand's daily run finished, what the scraping provider used and
 * refused, and how big the answer tables are. The staff page reads it
 * (GET /api/internal/tracking-health), and staff are e-mailed when:
 *
 *   credits      the provider refused a task for credits in the last hour
 *                (also at once, from the refusal: provider-usage.js)
 *   low_credits  the credit left, from the balance staff entered after a
 *                top-up, lasts fewer days than they set
 *   late_run     a brand's run hasn't finished LATE_AFTER_MS after its start
 *   backlog      over BACKLOG_LIMIT tasks have waited more than an hour
 *   disk         the database is over DISK_WARN_RATIO of its disk
 *
 * Each kind goes out at most once an hour while it lasts (a late run at
 * most every 8 hours: LATE_RUN_GAP_MS)
 * (tracking_alert_sends), to TRACKING_ALERT_RECIPIENTS, else the daily
 * health report's HEALTH_REPORT_RECIPIENTS. Without either, nothing is sent.
 *
 * The provider has no balance API, so "credits left" is the balance staff
 * entered minus what its tasks reported from that day on: an estimate that
 * errs on the low side. A credit refusal's own message carries the real
 * balance, kept with the day.
 */
import supabaseAdmin from '../../config/supabase.js';
import { isCloud } from '../../config/plans.js';
import { sendEmail } from '../email.js';
import { logger } from '../logger.js';
import { escapeHtml } from '../notifications/email-shell.js';
import { flushProviderUsage } from '../provider-usage.js';
import { dailyRunEligible } from '../tracking-brands.js';
import { lastDueStart, trackingZoneOf } from '../tracking-schedule.js';

const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;

/** A run not finished this long after its start is late. */
export const LATE_AFTER_MS = 4 * HOUR_MS;
/** Tasks waiting over an hour, across brands, that alert. */
export const BACKLOG_LIMIT = 1_000;
/** The share of the disk that alerts. */
export const DISK_WARN_RATIO = 0.8;
/** A kind of alert goes out again only after this long (an hour, less a cron's drift). */
export const ALERT_GAP_MS = 55 * 60_000;
/**
 * Late runs are told at most three times a day (owner, 2026-12-17): a run
 * that is late stays late for hours, and an hourly mail about it is noise.
 */
export const LATE_RUN_GAP_MS = 8 * HOUR_MS - 5 * 60_000;

/** How long a kind waits before it goes out again. */
export const alertGap = (kind) => (kind === 'late_run' ? LATE_RUN_GAP_MS : ALERT_GAP_MS);
/** The UTC hour of the daily batch, for brands with no tracking time zone. */
export const BATCH_HOUR_UTC = 2;
/** Days of nightly jobs read: the brands that track daily. */
const HISTORY_DAYS = 8;
/** A run's job may be created a little before its due hour. */
const START_SLACK_MS = 10 * 60_000;

export const ALERT_KINDS = ['credits', 'low_credits', 'late_run', 'backlog', 'disk'];

const DEFAULT_SETTINGS = {
  balance_after_top_up: null,
  topped_up_at: null,
  warn_days: 3,
  disk_limit_gb: 200,
  alert_recipients: [],
};

const utcDay = (at) => new Date(at).toISOString().slice(0, 10);

/** The latest daily batch start (02:00 UTC) at or before `now`. */
export function batchStart(now) {
  const d = new Date(now);
  const start = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), BATCH_HOUR_UTC);
  return new Date(start <= d.getTime() ? start : start - DAY_MS);
}

/** When the run a brand is on now should have started: its zone's, else the batch's. */
export function cycleStart(zone, now) {
  return (zone && lastDueStart(zone, now)) || batchStart(now);
}

/**
 * The provider's days summed over providers, today's counts, the average
 * use a day, and the credit left from the balance staff entered.
 *
 * @param {Array<object>} days tracking_provider_days rows, any order
 * @param {object} settings tracking_alert_settings
 * @param {number} now
 */
export function summarizeProvider(days, settings, now) {
  const today = utcDay(now);
  const byDay = new Map();
  let lastBalance = null;
  for (const row of days) {
    const d = byDay.get(row.day) ?? {
      credits: 0,
      refusedCredits: 0,
      refusedRateLimit: 0,
      refusedServer: 0,
      refusedOther: 0,
      firstCreditRefusalAt: null,
      lastCreditRefusalAt: null,
    };
    d.credits += Number(row.credits_used) || 0;
    d.refusedCredits += row.refused_credits ?? 0;
    d.refusedRateLimit += row.refused_rate_limit ?? 0;
    d.refusedServer += row.refused_server ?? 0;
    d.refusedOther += row.refused_other ?? 0;
    const first = row.first_credit_refusal_at;
    const last = row.last_credit_refusal_at;
    if (first && (!d.firstCreditRefusalAt || first < d.firstCreditRefusalAt)) {
      d.firstCreditRefusalAt = first;
    }
    if (last && (!d.lastCreditRefusalAt || last > d.lastCreditRefusalAt)) {
      d.lastCreditRefusalAt = last;
    }
    byDay.set(row.day, d);
    if (row.last_reported_balance != null && last) {
      if (!lastBalance || last > lastBalance.at) {
        lastBalance = { balance: Number(row.last_reported_balance), at: last };
      }
    }
  }

  const todayRow = byDay.get(today) ?? null;
  // The average over the last seven days with any use, today left out.
  const pastDays = [...byDay.keys()]
    .filter((day) => day < today)
    .sort()
    .slice(-7);
  const pastCredits = pastDays.reduce((sum, day) => sum + byDay.get(day).credits, 0);
  const averageCredits = pastDays.length ? pastCredits / pastDays.length : null;

  let creditsLeft = null;
  let daysLeft = null;
  if (settings.balance_after_top_up != null && settings.topped_up_at) {
    const from = utcDay(settings.topped_up_at);
    let used = 0;
    for (const [day, d] of byDay) if (day >= from) used += d.credits;
    creditsLeft = Number(settings.balance_after_top_up) - used;
    if (averageCredits && averageCredits > 0) daysLeft = Math.max(creditsLeft, 0) / averageCredits;
  }

  return {
    today: {
      credits: todayRow?.credits ?? 0,
      refusedCredits: todayRow?.refusedCredits ?? 0,
      refusedRateLimit: todayRow?.refusedRateLimit ?? 0,
      refusedServer: todayRow?.refusedServer ?? 0,
      refusedOther: todayRow?.refusedOther ?? 0,
      firstCreditRefusalAt: todayRow?.firstCreditRefusalAt ?? null,
    },
    lastCreditRefusalAt: [...byDay.values()].reduce(
      (latest, d) =>
        d.lastCreditRefusalAt && (!latest || d.lastCreditRefusalAt > latest)
          ? d.lastCreditRefusalAt
          : latest,
      null,
    ),
    lastBalance,
    averageCredits,
    creditsLeft,
    daysLeft,
  };
}

/**
 * One row per brand that tracks daily: its current run and how far it got.
 *
 * `caughtUp`: the empty cells answered the same day after all, by brand,
 * platform and UTC day (00692 tracking_caught_up_by_brand): the same-day
 * retry and catch-up. They count as answered, not missing.
 *
 * @param {{ jobs: Array<object>, brands: Array<object>, pending: Array<object>, caughtUp?: Array<object>, now: number, zoned?: boolean }} input
 */
export function brandRuns({ jobs, brands, pending, caughtUp = [], now, zoned = true }) {
  const pendingOf = new Map(
    pending.map((p) => [
      p.brand_id,
      { waiting: Number(p.pending) || 0, overAnHour: Number(p.over_an_hour) || 0 },
    ]),
  );
  const jobsOf = new Map();
  for (const job of jobs) {
    // Not the day's run: one started by hand, or a same-day catch-up of its
    // empty cells (tracking-catch-up.js), which would hide how the run went.
    if (job.data?.immediate === true || job.data?.catchUp) continue;
    const list = jobsOf.get(job.brand_id) ?? [];
    list.push(job);
    jobsOf.set(job.brand_id, list);
  }

  const rows = [];
  for (const brand of brands) {
    if (!jobsOf.has(brand.id)) continue;
    const zone = zoned ? trackingZoneOf(brand) : null;
    const start = cycleStart(zone, now);
    const job = jobsOf
      .get(brand.id)
      .filter((j) => Date.parse(j.created_at) >= start.getTime() - START_SLACK_MS)
      .sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at))[0];
    const { waiting, overAnHour } = pendingOf.get(brand.id) ?? { waiting: 0, overAnHour: 0 };
    const overdue = now - start.getTime() > LATE_AFTER_MS;
    // The cycle's UTC day(s): a zoned run may start the UTC day before.
    const fromDay = utcDay(start);
    const recovered = caughtUp
      .filter((c) => c.brand_id === brand.id && String(c.day) >= fromDay)
      .reduce((n, c) => n + (Number(c.caught_up) || 0), 0);

    let status;
    let planned = null;
    let answered = null;
    let refused = 0;
    if (!job) status = overdue ? 'not_started' : 'queued';
    else {
      planned = job.result?.plannedTasks ?? job.progress?.total ?? null;
      refused = job.result?.refusedTasks ?? 0;
      if (job.status === 'completed') {
        answered = job.result?.resultCount ?? null;
        status = 'done';
      } else if (job.status === 'failed') status = 'failed';
      else if (job.status === 'cancelled') status = 'cancelled';
      else {
        answered = job.progress?.current ?? null;
        status = job.status === 'active' ? 'running' : 'queued';
      }
    }
    const missing =
      status === 'done' && planned != null && answered != null
        ? Math.max(planned - answered - recovered - waiting, 0)
        : Math.max(refused - recovered, 0);
    const late = (status === 'running' || status === 'queued') && overdue;

    rows.push({
      brandId: brand.id,
      brandName: brand.name,
      zone: zone ?? 'UTC',
      dueAt: start.toISOString(),
      startedAt: job ? (job.started_at ?? job.created_at) : null,
      finishedAt: job?.completed_at ?? null,
      status,
      late,
      failedReason: job?.failed_reason ?? null,
      planned,
      answered,
      waiting,
      waitingOverAnHour: overAnHour,
      missing,
      refused,
      caughtUp: recovered,
      problem: status === 'not_started' || status === 'failed' || late || missing > 0,
    });
  }
  return rows.sort(
    (a, b) =>
      Number(b.problem) - Number(a.problem) ||
      a.zone.localeCompare(b.zone) ||
      a.brandName.localeCompare(b.brandName),
  );
}

/** The runs' counts, and per zone when its last brand finished. */
export function summarizeRuns(rows) {
  const count = (fn) => rows.filter(fn).length;
  const sum = (key) => rows.reduce((s, r) => s + (Number(r[key]) || 0), 0);
  const zones = new Map();
  for (const r of rows) {
    const z = zones.get(r.zone) ?? {
      zone: r.zone,
      brands: 0,
      dueAt: r.dueAt,
      lastFinishedAt: null,
      finished: true,
      tasks: 0,
    };
    z.brands += 1;
    z.tasks += Number(r.planned) || 0;
    if (r.status === 'done' && r.finishedAt) {
      if (!z.lastFinishedAt || r.finishedAt > z.lastFinishedAt) z.lastFinishedAt = r.finishedAt;
    } else if (r.status !== 'failed' && r.status !== 'cancelled') z.finished = false;
    zones.set(r.zone, z);
  }
  return {
    counts: {
      due: rows.length,
      done: count((r) => r.status === 'done'),
      running: count((r) => r.status === 'running' || r.status === 'queued'),
      notStarted: count((r) => r.status === 'not_started'),
      failed: count((r) => r.status === 'failed'),
      late: count((r) => r.late),
    },
    tasks: {
      planned: sum('planned'),
      answered: sum('answered'),
      waiting: sum('waiting'),
      waitingOverAnHour: sum('waitingOverAnHour'),
      missing: sum('missing'),
      caughtUp: sum('caughtUp'),
    },
    zones: [...zones.values()]
      .map((z) => ({
        ...z,
        lastFinishedAt: z.finished ? z.lastFinishedAt : null,
        late: z.finished
          ? Boolean(z.lastFinishedAt) &&
            Date.parse(z.lastFinishedAt) - Date.parse(z.dueAt) > LATE_AFTER_MS
          : false,
      }))
      .sort((a, b) => a.zone.localeCompare(b.zone)),
  };
}

/**
 * The database's size against its disk, and the week's growth from the
 * daily snapshots (the oldest of the last seven days).
 */
export function summarizeDatabase(sizes, history, settings, now) {
  if (!sizes) return null;
  const diskBytes = Number(settings.disk_limit_gb) * 1024 ** 3;
  const weekAgo = utcDay(now - 7 * DAY_MS);
  const base = history
    .filter((h) => h.day >= weekAgo && h.day < utcDay(now))
    .sort((a, b) => (a.day < b.day ? -1 : 1))[0];
  const grew = (key, value) => (base ? Number(value) - Number(base[key]) : null);
  const database = Number(sizes.database_bytes);
  const results = Number(sizes.results_bytes);
  const citations = Number(sizes.citations_bytes);
  const weekGrowth = grew('database_bytes', database);
  return {
    diskBytes,
    share: diskBytes > 0 ? database / diskBytes : null,
    since: base?.day ?? null,
    tables: {
      results: {
        bytes: results,
        rows: Number(sizes.results_rows),
        growth: grew('results_bytes', results),
      },
      citations: {
        bytes: citations,
        rows: Number(sizes.citations_rows),
        growth: grew('citations_bytes', citations),
      },
      other: {
        bytes: database - results - citations,
        growth:
          base != null
            ? weekGrowth - grew('results_bytes', results) - grew('citations_bytes', citations)
            : null,
      },
    },
    database: { bytes: database, growth: weekGrowth },
    weeksToFull:
      weekGrowth && weekGrowth > 0 && diskBytes > database
        ? (diskBytes - database) / weekGrowth
        : null,
  };
}

/** The kinds of alert the health asks for now. */
export function alertsDue(health, now) {
  const due = [];
  const { provider, runs, database, settings } = health;
  if (provider?.lastCreditRefusalAt && now - Date.parse(provider.lastCreditRefusalAt) <= HOUR_MS) {
    due.push('credits');
  }
  if (provider?.daysLeft != null && provider.daysLeft < settings.warn_days) due.push('low_credits');
  if (runs?.rows.some((r) => r.late || r.status === 'not_started')) due.push('late_run');
  if (runs && runs.summary.tasks.waitingOverAnHour > BACKLOG_LIMIT) due.push('backlog');
  if (database?.share != null && database.share >= DISK_WARN_RATIO) due.push('disk');
  return due;
}

// ── Reads ──────────────────────────────────────────────────────────────────

async function readSettings() {
  const { data, error } = await supabaseAdmin
    .from('tracking_alert_settings')
    .select(
      'balance_after_top_up, topped_up_at, warn_days, disk_limit_gb, alert_recipients, updated_at',
    )
    .maybeSingle();
  if (error) throw new Error(error.message);
  return { ...DEFAULT_SETTINGS, ...(data ?? {}) };
}

async function readProvider(now, settings) {
  const since = utcDay(
    Math.min(
      now - HISTORY_DAYS * DAY_MS,
      settings.topped_up_at ? Date.parse(settings.topped_up_at) : now,
    ),
  );
  const { data, error } = await supabaseAdmin
    .from('tracking_provider_days')
    .select('*')
    .gte('day', since)
    .order('day', { ascending: true });
  if (error) throw new Error(error.message);
  return summarizeProvider(data ?? [], settings, now);
}

/**
 * The brands whose daily run should start today, as the run itself decides
 * (listDailyTrackingBrands + dailyRunEligible): a paused or demo brand, one
 * Ansvisor staff stopped, a workspace without an active plan or daily
 * monitoring, or a brand with no active prompts is skipped on purpose and is
 * never reported as not started.
 */
export async function dueBrands(brands, eligible = dailyRunEligible) {
  const plans = {};
  const due = [];
  for (const brand of brands) {
    if (brand.is_active === false || brand.is_demo === true || brand.staff_stopped_at) continue;
    if (await eligible(brand, plans)) due.push(brand);
  }
  return due;
}

async function readRuns(now) {
  const since = new Date(now - HISTORY_DAYS * DAY_MS).toISOString();
  const { data: jobs, error } = await supabaseAdmin
    .from('jobs')
    .select(
      'id, brand_id, status, data, progress, result, failed_reason, created_at, started_at, completed_at',
    )
    .eq('type', 'tracking')
    .gte('created_at', since);
  if (error) throw new Error(error.message);
  const ids = [
    ...new Set((jobs ?? []).filter((j) => j.data?.immediate !== true).map((j) => j.brand_id)),
  ];
  let brands = [];
  if (ids.length) {
    const { data, error: brandError } = await supabaseAdmin
      .from('brands')
      .select('id, name, organization_id, tracking_time_zone, is_active, is_demo, staff_stopped_at')
      .in('id', ids);
    if (brandError) throw new Error(brandError.message);
    brands = await dueBrands(data ?? []);
  }
  const { data: pending, error: pendingError } = await supabaseAdmin.rpc(
    'tracking_pending_by_brand',
  );
  if (pendingError) throw new Error(pendingError.message);
  // Answers the same-day retry and catch-up brought in (00692). Before the
  // migration, or when unreadable, none: the counts are as before.
  const { data: caughtUp, error: caughtError } = await supabaseAdmin.rpc(
    'tracking_caught_up_by_brand',
    { p_since: utcDay(now - 2 * DAY_MS) },
  );
  if (caughtError) logger.warn({ err: caughtError }, '[tracking-health] caught-up counts unread');
  const rows = brandRuns({
    jobs: jobs ?? [],
    brands,
    pending: pending ?? [],
    caughtUp: caughtUp ?? [],
    now,
    zoned: isCloud(),
  });
  return { rows, summary: summarizeRuns(rows) };
}

async function readDatabase(now, settings) {
  const { data, error } = await supabaseAdmin.rpc('tracking_db_sizes');
  if (error) throw new Error(error.message);
  const sizes = Array.isArray(data) ? data[0] : data;
  if (!sizes) return null;
  const today = utcDay(now);
  // Today's snapshot, for next week's growth.
  const { error: snapError } = await supabaseAdmin.from('tracking_db_size_days').upsert({
    day: today,
    database_bytes: sizes.database_bytes,
    results_bytes: sizes.results_bytes,
    citations_bytes: sizes.citations_bytes,
  });
  if (snapError) logger.warn({ err: snapError }, '[tracking-health] size snapshot not saved');
  const { data: history, error: historyError } = await supabaseAdmin
    .from('tracking_db_size_days')
    .select('day, database_bytes, results_bytes, citations_bytes')
    .gte('day', utcDay(now - 8 * DAY_MS));
  if (historyError) throw new Error(historyError.message);
  return summarizeDatabase(sizes, history ?? [], settings, now);
}

async function readSends() {
  const { data, error } = await supabaseAdmin
    .from('tracking_alert_sends')
    .select('kind, last_sent_at');
  if (error) throw new Error(error.message);
  return Object.fromEntries((data ?? []).map((r) => [r.kind, r.last_sent_at]));
}

/** A part that fails reads as { error } instead of failing the page. */
async function part(name, fn) {
  try {
    return await fn();
  } catch (err) {
    logger.error({ err, part: name }, '[tracking-health] read failed');
    return { error: err.message };
  }
}

const failed = (value) => value && typeof value === 'object' && 'error' in value;

/** Everything the staff page shows. */
export async function collectTrackingHealth(now = Date.now()) {
  const settings = await part('settings', readSettings);
  const usable = failed(settings) ? DEFAULT_SETTINGS : settings;
  const [provider, runs, database, sends] = await Promise.all([
    part('provider', () => readProvider(now, usable)),
    part('runs', () => readRuns(now)),
    part('database', () => readDatabase(now, usable)),
    part('sends', readSends),
  ]);
  return {
    generatedAt: new Date(now).toISOString(),
    settings: usable,
    provider,
    runs,
    database,
    sends: failed(sends) ? {} : sends,
  };
}

// ── Alerts ─────────────────────────────────────────────────────────────────

/**
 * Who the alerts e-mail: the list staff saved on the Tracking health page
 * (00636), else the API server's (TRACKING_ALERT_RECIPIENTS, else the daily
 * health report's).
 */
export function alertRecipients(env = process.env, saved = []) {
  const own = (Array.isArray(saved) ? saved : []).map((s) => String(s).trim()).filter(Boolean);
  const list = own.length
    ? own
    : (env.TRACKING_ALERT_RECIPIENTS || env.HEALTH_REPORT_RECIPIENTS || '')
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
  return [...new Set(list)];
}

/** The saved list read now; the server's list when the settings can't be read. */
async function currentRecipients() {
  try {
    const settings = await readSettings();
    return alertRecipients(process.env, settings.alert_recipients);
  } catch (err) {
    logger.warn({ err }, '[tracking-health] settings unreadable, using the server list');
    return alertRecipients();
  }
}

const number = (n) => Math.round(Number(n) || 0).toLocaleString('en-US');
const gb = (bytes) => `${(Number(bytes) / 1024 ** 3).toFixed(1)} GB`;

/** One line per kind, plain words, no provider name. */
export function alertLines(kinds, health) {
  const { provider, runs, database, settings } = health;
  const lines = [];
  for (const kind of kinds) {
    if (kind === 'credits') {
      const balance = provider.lastBalance
        ? ` It reported a balance of ${number(provider.lastBalance.balance)}.`
        : '';
      lines.push(
        `The scraping provider is refusing tasks for credits: ${number(provider.today.refusedCredits)} today, the last at ${provider.lastCreditRefusalAt}.${balance} No brand on it gets new answers until credits are topped up.`,
      );
    } else if (kind === 'low_credits') {
      lines.push(
        `Scraping provider credits run out in about ${provider.daysLeft.toFixed(1)} days (about ${number(provider.creditsLeft)} left, ${number(provider.averageCredits)} used a day; warns under ${settings.warn_days}).`,
      );
    } else if (kind === 'late_run') {
      const late = runs.rows.filter((r) => r.late || r.status === 'not_started');
      lines.push(
        `${late.length} brand run(s) not finished ${LATE_AFTER_MS / HOUR_MS} hours after their start: ${late
          .slice(0, 10)
          .map((r) => `${r.brandName} (${r.status === 'not_started' ? 'not started' : r.status})`)
          .join(', ')}${late.length > 10 ? '…' : ''}.`,
      );
    } else if (kind === 'backlog') {
      lines.push(
        `${number(runs.summary.tasks.waitingOverAnHour)} tasks have waited over an hour for an answer (limit ${number(BACKLOG_LIMIT)}).`,
      );
    } else if (kind === 'disk') {
      lines.push(
        `The database is ${Math.round(database.share * 100)}% of its disk (${gb(database.database.bytes)} of ${gb(database.diskBytes)}).`,
      );
    }
  }
  return lines;
}

const TITLES = {
  credits: 'scraping provider out of credits',
  low_credits: 'scraping provider credits low',
  late_run: 'tracking runs late',
  backlog: 'tracking tasks waiting',
  disk: 'database disk filling up',
};

/**
 * E-mail staff the kinds of alert that are due and weren't sent in the last
 * alertGap(kind). `only` limits the kinds looked at. Returns the kinds sent.
 */
export async function sendTrackingAlerts(now = Date.now(), { only = ALERT_KINDS, health } = {}) {
  const to = await currentRecipients();
  if (to.length === 0) return [];
  const sends = await readSends();
  const open = only.filter((k) => !sends[k] || now - Date.parse(sends[k]) >= alertGap(k));
  if (open.length === 0) return [];

  const current = health ?? (await collectTrackingHealth(now));
  for (const key of ['provider', 'runs', 'database']) {
    if (failed(current[key])) current[key] = null;
  }
  const kinds = alertsDue(current, now).filter((k) => open.includes(k));
  if (kinds.length === 0) return [];

  // Claimed before sending: a second check in the meantime sends nothing.
  const at = new Date(now).toISOString();
  const { error } = await supabaseAdmin
    .from('tracking_alert_sends')
    .upsert(kinds.map((kind) => ({ kind, last_sent_at: at })));
  if (error) throw new Error(error.message);

  const lines = alertLines(kinds, current);
  const page = `${(process.env.PUBLIC_APP_URL || 'http://localhost:3000').replace(/\/$/, '')}/dashboard/admin/tracking-health`;
  const subject = `[Ansvisor] Tracking alert: ${kinds.map((k) => TITLES[k]).join(', ')}`;
  const again = kinds.every((k) => k === 'late_run')
    ? 'Sent again at most every 8 hours while it lasts.'
    : 'Sent again at most once an hour while it lasts.';
  const html = `<div style="font-family:sans-serif;font-size:14px;line-height:1.5">
  <ul>${lines.map((l) => `<li>${escapeHtml(l)}</li>`).join('')}</ul>
  <p><a href="${escapeHtml(page)}">Open Tracking health</a>. ${again}</p>
</div>`;
  const sent = await sendEmail({ to, subject, html });
  logger.warn({ kinds, sent }, '[tracking-health] staff alert');
  return sent ? kinds : [];
}

/** From a credit refusal (provider-usage.js): write the counts, then alert. */
export async function alertCreditRefusal(now = Date.now()) {
  if ((await currentRecipients()).length === 0) return [];
  const sends = await readSends();
  if (sends.credits && now - Date.parse(sends.credits) < ALERT_GAP_MS) return [];
  await flushProviderUsage();
  const settings = await readSettings();
  const provider = await readProvider(now, settings);
  return sendTrackingAlerts(now, {
    only: ['credits'],
    health: { provider, runs: null, database: null, settings },
  });
}
