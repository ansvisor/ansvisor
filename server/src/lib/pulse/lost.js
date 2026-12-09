import { logger } from '../logger.js';

/**
 * Lost this week in the weekly e-mails and the weekly Slack Pulse
 * (development plan, item 01b): how many spots the brand lost in AI answers,
 * on how many prompts, who took the most, and the first few, from the same
 * function Visibility › Lost this week reads (visibility_lost_prompts, 00591).
 * A spot is one prompt on one engine; it is lost when the engine named the
 * brand last week and this week, with answers, names it nowhere ('gone') or
 * 2 or more places lower ('dropped').
 *
 * No AI requests: one read per brand and week, of the view stored after the
 * brand's rollups refresh (00595) when it is that week's, else of the rollups.
 */

/** The lost spots an e-mail or the Slack Pulse names; the rest are counted. */
export const LOST_LISTED = 3;

/** The database client, loaded on the first read: the summary below is pure. */
const database = async () => (await import('../../config/supabase.js')).default;

const count = (value) => (Number.isFinite(Number(value)) ? Math.max(0, Math.round(value)) : 0);

/** Where a side named the brand ("2" for #2), or null when it didn't. */
function placeOf(side) {
  if (!side || !(Number(side.mentions) > 0)) return null;
  const position = Number(side.position);
  return Number.isFinite(position) && position > 0 ? Math.round(position) : null;
}

/**
 * The function's answer, summed up for a message: null when it isn't one or
 * nothing was lost.
 * @returns {{ asOf: string|null, losses: number, prompts: number, lastWeekLost: number, regained: number, rival: { name: string, count: number }|null, top: Array<{ text: string, platform: string, kind: 'gone'|'dropped', before: number|null, now: number|null, rival: string|null }> }|null}
 */
export function summarizeLost(raw) {
  if (!raw || typeof raw !== 'object' || !Array.isArray(raw.cells)) return null;
  const cells = raw.cells.filter(
    (c) =>
      c &&
      typeof c.prompt_id === 'string' &&
      typeof c.text === 'string' &&
      typeof c.platform === 'string' &&
      (c.kind === 'gone' || c.kind === 'dropped'),
  );
  if (cells.length === 0) return null;

  // The competitor that took the most spots; a tie goes to the first listed.
  const rivals = new Map();
  for (const cell of cells) {
    const name = typeof cell.rival?.name === 'string' ? cell.rival.name : null;
    if (name) rivals.set(name, (rivals.get(name) ?? 0) + 1);
  }
  let rival = null;
  for (const [name, n] of rivals) if (!rival || n > rival.count) rival = { name, count: n };

  return {
    asOf: typeof raw.as_of === 'string' ? raw.as_of : null,
    losses: cells.length,
    prompts: new Set(cells.map((c) => c.prompt_id)).size,
    lastWeekLost: count(raw.last_week_lost),
    regained: count(raw.regained),
    rival,
    // The function lists the spots the brand dropped out of first, then by
    // how often it was named the week before.
    top: cells.slice(0, LOST_LISTED).map((c) => ({
      text: c.text,
      platform: c.platform,
      kind: c.kind,
      before: placeOf(c.before),
      now: placeOf(c.now),
      rival: typeof c.rival?.name === 'string' ? c.rival.name : null,
    })),
  };
}

/** PostgREST's "no such function": a database before 00591. */
const MISSING_FUNCTION = new Set(['PGRST202', '42883']);

/**
 * A brand's lost spots, for the week ending on `to` (YYYY-MM-DD) or on its
 * latest day with answers; null when nothing was lost, the database predates
 * 00591, or the read fails (logged): a message is never held back for it.
 */
export async function readLostWeek(brandId, { to = null } = {}) {
  try {
    const supabaseAdmin = await database();
    const { data, error } = await supabaseAdmin.rpc('visibility_lost_prompts', {
      p_brand_id: brandId,
      ...(to ? { p_to: to } : {}),
    });
    if (error) {
      if (!MISSING_FUNCTION.has(error.code)) {
        logger.warn({ brandId, code: error.code ?? null }, 'lost this week: read failed');
      }
      return null;
    }
    return summarizeLost(data);
  } catch (err) {
    logger.warn({ err, brandId }, 'lost this week: read failed');
    return null;
  }
}

/** Lost this week's page in the app, from Visibility's address. */
export const lostUrlOf = (insightsUrl) => `${String(insightsUrl).replace(/\/+$/, '')}/lost`;
