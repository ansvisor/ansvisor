/**
 * A change a person made themselves, on their own site, marked as live from
 * Action Center (Proof Engine PR 2): a ship event (kind manual, source
 * action_center, 00421) and its Pending measurement, on the action's frozen
 * targets (resolveTargets), so the nightly job (job.js) measures it at 7,
 * 14, 30 and 90 days against untouched similar prompts. No engine query and
 * no model call: the ledger reads tracking data already collected.
 *
 *   * The day it went live is today or up to MAX_BACKDATE_DAYS before: the
 *     baseline is the 14 days before that day, so a change made last week
 *     is still measured, its first checkpoints read the next night.
 *   * One ship event per action. An action that has one already (its page
 *     a CMS confirmed, an agent's go-live, an earlier mark) keeps it: two on
 *     the same targets would make each other Not measurable. A second click
 *     racing the first is taken back after its insert, the earliest kept.
 *   * Never a demo brand's: a demo never ships.
 *
 * Every read and write is on the admin client, so the action is read by its
 * id and then checked against the caller's brand access (assertBrandAccess),
 * and the ship event is written for that brand's own organization.
 */

import supabaseAdmin from '../../config/supabase.js';
import { assertBrandAccess } from '../access.js';
import { clip, ImpactDbError, seedMeasurements } from './ship.js';

/** How far back a person can say their change went live (days, today included as 0). */
export const MAX_BACKDATE_DAYS = 30;
/** The kinds of change the ledger names (ship_events.change_type, 00421). */
export const CHANGE_TYPES = Object.freeze(['content', 'technical', 'outreach']);

const DAY_MS = 86_400_000;

/** An error the route answers as it is: its status and a code the dashboard reads. */
function refused(message, status, code) {
  const err = new Error(message);
  err.status = status;
  err.code = code;
  return err;
}

/** A page address the ledger keeps: http(s), at most 2000 characters (00421); null otherwise. */
function pageAddress(value) {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return /^https?:\/\/\S+$/i.test(trimmed) && trimmed.length <= 2000 ? trimmed : null;
}

/**
 * When the change went live, as the ship event keeps it: now for today, or
 * midday UTC of an earlier day (the ledger reads only the UTC day). The day
 * is the person's own, picked in their time zone, so a day one ahead of
 * UTC's is today too, and the earliest is one further back than
 * MAX_BACKDATE_DAYS. Null for a later day, an earlier one, or no day.
 *
 * @param {string} day YYYY-MM-DD
 * @param {Date} now
 */
export function shippedAtOf(day, now) {
  if (typeof day !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(day)) return null;
  const at = Date.parse(`${day}T00:00:00Z`);
  if (Number.isNaN(at) || new Date(at).toISOString().slice(0, 10) !== day) return null;
  const today = Date.parse(`${now.toISOString().slice(0, 10)}T00:00:00Z`);
  if (at > today + DAY_MS || at < today - (MAX_BACKDATE_DAYS + 1) * DAY_MS) return null;
  return at >= today ? now.toISOString() : `${day}T12:00:00.000Z`;
}

/** The action's ship events, oldest first: the one it keeps is the first. */
async function shipsOf(db, actionId) {
  const { data, error } = await db
    .from('ship_events')
    .select('id, shipped_at, kind')
    .eq('action_id', actionId)
    .order('created_at', { ascending: true })
    .order('id', { ascending: true });
  if (error) throw new ImpactDbError('action ship events read', error);
  return data ?? [];
}

/** The number of prompts a ship event's measurement targets. */
async function targetPromptCount(db, shipEventId) {
  const { data, error } = await db
    .from('impact_measurements')
    .select('targets')
    .eq('ship_event_id', shipEventId)
    .maybeSingle();
  if (error) throw new ImpactDbError('measurement read', error);
  return (Array.isArray(data?.targets) ? data.targets : []).filter((t) => t?.type === 'prompt')
    .length;
}

/**
 * Marks an action's change as live: the ship event and its Pending
 * measurement, or the one the action has already.
 *
 * @param {{ actionId: string, userId: string, day: string, changeType: string,
 *   url?: string|null, now?: Date, db?: object }} input
 * @returns {Promise<{ id: string, created: boolean, shippedAt: string, targetPrompts: number }>}
 */
export async function shipActionManually({
  actionId,
  userId,
  day,
  changeType,
  url = null,
  now = new Date(),
  db = supabaseAdmin,
}) {
  if (!CHANGE_TYPES.includes(changeType)) {
    throw refused('Choose what kind of change it was.', 400, 'invalid_change_type');
  }
  const shippedAt = shippedAtOf(day, now);
  if (!shippedAt) {
    throw refused(
      `Choose today or a day in the last ${MAX_BACKDATE_DAYS} days.`,
      400,
      'invalid_day',
    );
  }
  if (url != null && url !== '' && !pageAddress(url)) {
    throw refused('Enter the page as a full address, starting with https://.', 400, 'invalid_url');
  }

  const { data: action, error } = await db
    .from('actions')
    .select('id, brand_id, title, deleted_at')
    .eq('id', actionId)
    .maybeSingle();
  if (error) throw new ImpactDbError('action read', error);
  if (!action || action.deleted_at) throw refused('Action not found', 404, 'not_found');
  // A brand the caller can't see answers as an action that isn't there.
  const { brand } = await assertBrandAccess(action.brand_id, userId);
  if (brand.is_demo) throw refused('A demo brand never ships.', 409, 'demo');

  const [existing] = await shipsOf(db, action.id);
  if (existing) {
    return {
      id: existing.id,
      created: false,
      shippedAt: existing.shipped_at,
      targetPrompts: await targetPromptCount(db, existing.id),
    };
  }

  const { data: ship, error: insertError } = await db
    .from('ship_events')
    .insert({
      organization_id: brand.organization_id,
      brand_id: action.brand_id,
      kind: 'manual',
      title: clip(action.title || 'Action', 200),
      url: pageAddress(url),
      action_id: action.id,
      source: 'action_center',
      change_type: changeType,
      shipped_at: shippedAt,
      shipped_by: userId,
      execution_mode: 'manual',
    })
    .select('id, brand_id, action_id, content_draft_id, url, shipped_at')
    .single();
  if (insertError) throw new ImpactDbError('ship event insert', insertError);

  // Two clicks at once: the earliest stays, this one is taken back.
  const [first] = await shipsOf(db, action.id);
  if (first && first.id !== ship.id) {
    const { error: undoError } = await db.from('ship_events').delete().eq('id', ship.id);
    if (undoError) throw new ImpactDbError('second ship event delete', undoError);
    return {
      id: first.id,
      created: false,
      shippedAt: first.shipped_at,
      targetPrompts: await targetPromptCount(db, first.id),
    };
  }

  await seedMeasurements(db, [ship]);
  const { error: eventError } = await db.from('action_events').insert({
    action_id: action.id,
    event: 'went_live',
    data: { shipped_at: shippedAt, change_type: changeType },
    actor_id: userId,
  });
  if (eventError) throw new ImpactDbError('action event insert', eventError);

  return {
    id: ship.id,
    created: true,
    shippedAt,
    targetPrompts: await targetPromptCount(db, ship.id),
  };
}
