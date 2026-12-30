/**
 * How many prompts a workspace can track at once in a day, on a plan without
 * a limit on its on-demand runs (Enterprise; owner decision 2026-12-30).
 *
 * The plan limits the prompts tracked at a time, not those saved, and a
 * resumed prompt is asked straight away. Pausing a full plan's prompts and
 * resuming as many others, again and again, would ask several plans' worth
 * in one day. So on a UTC day a workspace's prompts are asked in at most
 * twice its plan's prompt locations: the scheduled runs count for as much as
 * the plan at most, and what people start themselves takes the rest. Past
 * that nothing is refused for good: the prompts stay tracked, and the next
 * daily run asks them. The scheduled runs themselves are never held back.
 *
 * Plans with a limit on on-demand runs (Starter, Growth) keep that one, and a
 * plan without a prompt limit has none.
 */
import supabaseAdmin from '../config/supabase.js';
import logger from './logger.js';

/** A day's prompt locations, over the plan's. */
export const DAILY_ASK_MULTIPLE = 2;

/** The plan's prompt locations when this limit applies to it, else null. */
function limitedLocations(plan) {
  const { maxDailyOnDemand, maxPrompts } = plan.limits;
  return maxDailyOnDemand === -1 && Number.isInteger(maxPrompts) && maxPrompts > 0
    ? maxPrompts
    : null;
}

/** The locations left to track now, from what was asked today. Pure. */
export function roomLeft(maxPrompts, { scheduled = 0, onDemand = 0 } = {}) {
  const used = Math.min(maxPrompts, scheduled) + onDemand;
  return Math.max(0, maxPrompts * DAILY_ASK_MULTIPLE - used);
}

/**
 * The prompt locations the workspace can still track now today; null when
 * its plan has no such limit. Unreadable: null, as tracking must go on.
 *
 * @param {string} organizationId
 * @param {{ limits: { maxPrompts: number, maxDailyOnDemand: number } }} plan with its overrides
 * @returns {Promise<number | null>}
 */
export async function onDemandRoom(organizationId, plan) {
  const maxPrompts = limitedLocations(plan);
  if (maxPrompts === null) return null;
  const { data, error } = await supabaseAdmin.rpc('org_prompts_asked_today', {
    p_organization_id: organizationId,
  });
  if (error) {
    logger.error({ err: error, organizationId }, "today's asked prompts unreadable; no limit");
    return null;
  }
  const row = data?.[0] ?? {};
  return roomLeft(maxPrompts, {
    scheduled: Number(row.scheduled) || 0,
    onDemand: Number(row.on_demand) || 0,
  });
}

/** A prompt's locations, one at least. */
const locationsOf = (prompt) =>
  Array.isArray(prompt.regions) && prompt.regions.length > 0 ? prompt.regions.length : 1;

/**
 * The prompts that fit `room`, in the order given, and those left for the
 * next daily run. `room` null: all of them fit. Pure.
 *
 * @template {{ regions?: unknown }} P
 * @param {P[]} prompts
 * @param {number | null} room
 * @returns {{ now: P[], later: P[] }}
 */
export function splitByRoom(prompts, room) {
  if (room === null) return { now: prompts, later: [] };
  const now = [];
  const later = [];
  let left = room;
  for (const prompt of prompts) {
    const cost = locationsOf(prompt);
    // From the first that doesn't fit on: the order decides, not the size.
    if (later.length === 0 && cost <= left) {
      now.push(prompt);
      left -= cost;
    } else {
      later.push(prompt);
    }
  }
  return { now, later };
}
