import { formatLocale, formatNumberIn, formatPercentIn, translator } from '../i18n.js';
import { numbersIn } from '../pulse/email.js';
import { localClock } from '../tracking-schedule.js';
import { moneyIn } from './ai-revenue-week.js';
import { changeLines } from './change-alerts-email.js';
import { appOrigin } from './email-shell.js';
import { sectionHtml, summaryHtml, tilesRow } from './summary-html.js';

/**
 * The monthly summary (value-prop plan item 10, the owner's mockup of 20 Dec):
 * on the 1st of each month, one e-mail per brand with last month on one
 * screen, for an owner, a boss or a client. It leads with the outcome, then
 * what moved it, the rivals and the next goal. Every figure is measured, each
 * against the month before; nothing is estimated.
 *
 * This file words it (pure); monthly-summary-send.js reads the figures and
 * sends it. The month is a calendar month in whole UTC days, as the daily
 * rollups keep them.
 */

export const KIND = 'monthly_summary';

/** The local hour a brand's summary goes from, on the 1st (its tracking time zone, else UTC). */
export const SEND_HOUR = 9;

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * The calendar month before `today` (YYYY-MM-DD) and the one before that:
 * their keys, first and last days, and their instants (end exclusive).
 */
export function lastMonth(today) {
  const [year, month] = today.split('-').map(Number);
  const first = new Date(Date.UTC(year, month - 2, 1));
  const end = new Date(Date.UTC(year, month - 1, 1));
  const prevFirst = new Date(Date.UTC(year, month - 3, 1));
  const iso = (d) => d.toISOString().slice(0, 10);
  return {
    key: iso(first).slice(0, 7),
    firstDay: iso(first),
    lastDay: iso(new Date(end - DAY_MS)),
    prevFirstDay: iso(prevFirst),
    prevLastDay: iso(new Date(first - DAY_MS)),
    start: first.toISOString(),
    end: end.toISOString(),
    prevStart: prevFirst.toISOString(),
  };
}

/**
 * Whether a brand's summary is due at `at`: the 1st, from 09:00 in its zone
 * (null: UTC), and the month it reports on. Later hours of the 1st catch up
 * a missed run; the send log keeps it to one.
 * @returns {ReturnType<typeof lastMonth> | null}
 */
export function dueMonth(at, zone) {
  const { day, hour } = localClock(at, zone ?? 'UTC');
  if (!day.endsWith('-01') || hour < SEND_HOUR) return null;
  return lastMonth(day);
}

/** A key that names the brand's summary of a month, for the send log. */
export const sendSubject = (month, brandId) => `monthly:${month.key}:${brandId}`;

/**
 * Who passed the brand during the month and whom it passed: a named
 * competitor below (or level with) it the month before and above it now,
 * and the other way, as the weekly Rivals part decides it for a week
 * (pulse/metrics.js). Widest gap first. None without a month before.
 * @param {{ brandRate: number, competitors: Map<string, { id: string, name: string, rate: number }>, answers?: number }} cur
 * @param {typeof cur} prev
 */
export function monthRivals(cur, prev) {
  const passedYou = [];
  const youPassed = [];
  if (!prev?.answers) return { passedYou, youPassed };
  for (const [id, comp] of cur.competitors) {
    const before = prev.competitors.get(id);
    if (!before || !comp.name) continue;
    const entry = { id, name: comp.name, theirs: comp.rate, yours: cur.brandRate };
    if (before.rate <= prev.brandRate && comp.rate > cur.brandRate) passedYou.push(entry);
    if (prev.brandRate <= before.rate && cur.brandRate > comp.rate) youPassed.push(entry);
  }
  passedYou.sort((a, b) => b.theirs - b.yours - (a.theirs - a.yours));
  youPassed.sort((a, b) => b.yours - b.theirs - (a.yours - a.theirs));
  return { passedYou, youPassed };
}

const round1 = (n) => Math.round(n * 10) / 10;

/** Up, down or same, from a change rounded as it is shown. */
const toneOf = (change) => {
  const shown = round1(Number(change) || 0);
  return shown > 0 ? 'up' : shown < 0 ? 'down' : 'same';
};

/** A month's name in the language, "November" or "November 2026". */
const monthName = (day, locale, withYear = false) =>
  new Date(`${day}T00:00:00Z`).toLocaleDateString(formatLocale(locale), {
    month: 'long',
    ...(withYear ? { year: 'numeric' } : {}),
    timeZone: 'UTC',
  });

const competitorUrl = (id) =>
  `${appOrigin()}/dashboard/competitors?competitor=${encodeURIComponent(id)}`;
const impactUrl = () => `${appOrigin()}/dashboard/reports/impact`;
const trafficUrl = () => `${appOrigin()}/dashboard/traffic`;
/** The button: the month's one-page Board Report, made on Reports if it isn't yet (web lib/reports/month-report.ts). */
const boardReportUrl = (month, brandId) =>
  `${appOrigin()}/dashboard/reports?make=board&month=${month.key}&brand=${encodeURIComponent(brandId)}`;

/** "Acme and Cedar", "Acme, Cedar and 2 more", as the weekly Rivals line says them. */
function namesOf(rivals, t) {
  if (rivals.length === 1) return rivals[0].name;
  if (rivals.length === 2) {
    return t('notifications.summary.rivalsTwo', { first: rivals[0].name, second: rivals[1].name });
  }
  return t('notifications.summary.rivalsMore', {
    first: rivals[0].name,
    second: rivals[1].name,
    more: rivals.length - 2,
  });
}

/** A change against the month before in %, signed; null without a month before to compare. */
const pctChange = (now, before) => (before > 0 ? ((now - before) / before) * 100 : null);

/**
 * @typedef {{
 *   brand: string,
 *   brandId: string,
 *   month: ReturnType<typeof lastMonth>,
 *   score: { now: number, before: number | null },
 *   board: ReturnType<typeof import('../pulse/rivals.js').standing>,
 *   rivals: ReturnType<typeof monthRivals>,
 *   traffic: { visits: number, before: number } | { connect: true } | null,
 *   revenue: { money: { currency: string | null, amount: number }, before: number | null } | null,
 *   proven: Array<{ title: string, effect: number }>,
 *   shipped: { total: number, automatic: number, team: number, pending: number },
 *   changes?: { total: number, top: object[], competitors: Map<string, string> } | null,
 * }} MonthFigures
 */

/** The tiles: the visibility score, the place among rivals, AI visits and AI revenue. */
function tilesOf(f, t, locale) {
  const k = (key, values) => t(`notifications.monthly.${key}`, values);
  const { format } = numbersIn(locale);
  const prevMonth = monthName(f.month.prevFirstDay, locale);
  const tiles = [];
  const change = f.score.before === null ? null : round1(f.score.now - f.score.before);
  const tone = change === null ? 'same' : toneOf(change);
  tiles.push({
    label: k('visibility'),
    value: format(round1(f.score.now)),
    tone,
    note:
      change === null
        ? ''
        : tone === 'same'
          ? k('same', { month: prevMonth })
          : // Where the score came from, never "pts" (#3815).
            k(tone === 'up' ? 'pointsUp' : 'pointsDown', {
              before: format(round1(f.score.before)),
            }),
  });
  if (f.board) {
    const { rank, of, prevRank } = f.board;
    tiles.push({
      label: k('rankLabel'),
      value: k('rank', { rank, of }),
      tone: prevRank === null || prevRank === rank ? 'same' : prevRank > rank ? 'up' : 'down',
      note:
        prevRank === null
          ? ''
          : prevRank === rank
            ? k('rankSame')
            : k(prevRank > rank ? 'rankUp' : 'rankDown', { rank: prevRank }),
    });
  }
  if (f.traffic && 'connect' in f.traffic) {
    tiles.push({
      label: t('notifications.summary.aiVisits'),
      value: '—',
      link: { label: k('connect'), url: trafficUrl() },
    });
  } else if (f.traffic) {
    const pct = pctChange(f.traffic.visits, f.traffic.before);
    tiles.push({
      label: t('notifications.summary.aiVisits'),
      value: formatNumberIn(locale, f.traffic.visits),
      tone: pct === null ? 'same' : toneOf(pct),
      note:
        pct === null || toneOf(pct) === 'same'
          ? ''
          : k(pct > 0 ? 'pctUp' : 'pctDown', { pct: formatPercentIn(locale, Math.abs(pct), 0) }),
    });
  }
  if (f.revenue) {
    const pct =
      f.revenue.before === null ? null : pctChange(f.revenue.money.amount, f.revenue.before);
    tiles.push({
      label: k('revenue'),
      value: moneyIn(locale, f.revenue.money),
      tone: pct === null ? 'same' : toneOf(pct),
      note:
        pct === null || toneOf(pct) === 'same'
          ? ''
          : k(pct > 0 ? 'pctUp' : 'pctDown', { pct: formatPercentIn(locale, Math.abs(pct), 0) }),
    });
  }
  return tiles;
}

/** "What moved it": the changes proven that month, and the changes shipped. */
function movedOf(f, t, locale) {
  const k = (key, values) => t(`notifications.monthly.${key}`, values);
  const { signedIn } = numbersIn(locale);
  const lines = [];
  const { proven, shipped } = f;
  if (proven.length === 1) {
    lines.push({
      text: k('provenOne', { title: proven[0].title, effect: signedIn(proven[0].effect) }),
      link: { label: k('provenOpen'), url: impactUrl() },
    });
  } else if (proven.length > 1) {
    const items = proven
      .slice(0, 2)
      .map((p) => k('provenItem', { title: p.title, effect: signedIn(p.effect) }));
    const average = proven.reduce((sum, p) => sum + p.effect, 0) / proven.length;
    lines.push({
      text: k('provenMany', {
        count: proven.length,
        average: signedIn(average),
        items:
          proven.length === 2
            ? t('notifications.summary.rivalsTwo', { first: items[0], second: items[1] })
            : t('notifications.summary.rivalsMore', {
                first: items[0],
                second: items[1],
                more: proven.length - 2,
              }),
      }),
      link: { label: k('provenOpen'), url: impactUrl() },
    });
  }
  if (shipped.total > 0) {
    const text =
      shipped.automatic > 0 && shipped.team > 0
        ? k('shippedBoth', {
            count: shipped.total,
            automatic: shipped.automatic,
            team: shipped.team,
          })
        : k(shipped.team > 0 ? 'shippedTeam' : 'shippedAuto', { count: shipped.total });
    // Nothing proven yet: say how many still wait on their verdict.
    const measuring =
      proven.length === 0 && shipped.pending > 0 ? k('measuring', { count: shipped.pending }) : '';
    lines.push(
      proven.length
        ? [text, measuring].filter(Boolean).join(' ')
        : {
            text: [text, measuring].filter(Boolean).join(' '),
            link: { label: k('provenOpen'), url: impactUrl() },
          },
    );
  }
  return lines;
}

/** "Rivals": who passed the brand and whom it passed during the month. */
function rivalsOf(f, t) {
  const k = (key, values) => t(`notifications.monthly.${key}`, values);
  const parts = [];
  if (f.rivals.youPassed.length)
    parts.push(k('youPassed', { names: namesOf(f.rivals.youPassed, t) }));
  if (f.rivals.passedYou.length)
    parts.push(k('passedYou', { names: namesOf(f.rivals.passedYou, t) }));
  return parts.length ? [parts.join(' ')] : [];
}

/** "Next goal": the competitor just above, and how far; at #1, the closest behind. */
function nextOf(f, t, locale) {
  const k = (key, values) => t(`notifications.monthly.${key}`, values);
  const { format } = numbersIn(locale);
  const next = f.board?.next;
  if (next) {
    return [
      {
        text: k('next', { name: next.name, rank: next.rank, gap: format(next.gap) }),
        link: { label: k('nextOpen'), url: competitorUrl(next.id) },
      },
    ];
  }
  const behind = f.board?.behind;
  if (behind) {
    return [
      {
        text: k('keepLead', { name: behind.name, gap: format(behind.gap) }),
        link: { label: k('keepLeadOpen'), url: competitorUrl(behind.id) },
      },
    ];
  }
  return [];
}

/** The title, which is also the subject: the outcome, said plainly. */
function titleOf(f, t, locale) {
  const k = (key, values) => t(`notifications.monthly.${key}`, values);
  const { format } = numbersIn(locale);
  const month = monthName(f.month.firstDay, locale);
  if (f.score.before === null) {
    return k('titleFirst', { brand: f.brand, score: format(round1(f.score.now)), month });
  }
  const change = round1(f.score.now - f.score.before);
  const tone = toneOf(change);
  // Both scores (#3815): "rose to 14/100, up from 12".
  const now = format(round1(f.score.now));
  const before = format(round1(f.score.before));
  if (tone === 'down') return k('titleDown', { brand: f.brand, now, before, month });
  if (tone === 'same') return k('titleSame', { brand: f.brand, month });
  const passed = f.rivals.youPassed.length;
  return passed
    ? k('titleUpPassed', { brand: f.brand, now, before, count: passed, month })
    : k('titleUp', { brand: f.brand, now, before, month });
}

/**
 * The e-mail for one brand's month, in `locale`. Someone outside the
 * workspace (`outside`) gets it without the button and the settings link:
 * they can't sign in, and the e-mail is the summary.
 * @param {MonthFigures} figures
 * @param {string} locale
 * @param {{ outside?: boolean }} [options]
 * @returns {{ subject: string, html: string }}
 */
export function renderMonthlySummary(figures, locale, { outside = false } = {}) {
  const t = translator(locale);
  const k = (key, values) => t(`notifications.monthly.${key}`, values);
  const title = titleOf(figures, t, locale);
  const lead =
    figures.score.before === null
      ? k('leadFirst', { brand: figures.brand })
      : k('lead', {
          brand: figures.brand,
          month: monthName(figures.month.prevFirstDay, locale),
        });
  const body = [
    `<div style="margin-top:14px;">${tilesRow(tilesOf(figures, t, locale))}</div>`,
    sectionHtml(k('moved'), movedOf(figures, t, locale)),
    sectionHtml(k('rivals'), rivalsOf(figures, t)),
    // The month's sharp changes (change alerts, 00691); no link for an outside reader.
    sectionHtml(
      t('notifications.changeAlerts.summaryMonth'),
      changeLines(figures.changes, locale, { link: !outside }),
    ),
    sectionHtml(k('nextTitle'), nextOf(figures, t, locale)),
    '<div style="height:18px;"></div>',
  ].join('');
  return {
    subject: title,
    html: summaryHtml({
      product: t('notifications.summary.product'),
      preheader: lead,
      eyebrow: k('eyebrow', { month: monthName(figures.month.firstDay, locale, true) }),
      title,
      lead,
      body,
      button: outside
        ? null
        : { label: k('button'), url: boardReportUrl(figures.month, figures.brandId) },
      why: k(outside ? 'whyOutside' : 'why', { brand: figures.brand }),
      change: outside ? null : t('notifications.change'),
    }),
  };
}
