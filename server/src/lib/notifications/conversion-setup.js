import supabaseAdmin from '../../config/supabase.js';
import { MANAGER_ROLES } from '../access.js';
import { claimSend, markSent } from './sends.js';

/**
 * The weekly summary's conversion set-up line (conversion setup, part 5;
 * owner 2026-12-13): "This week 31 visits came from AI. Turn on conversions
 * to see how many filled a form or ordered → Set up (no code, 3 minutes)",
 * in a brand's block for its admins and managers, while the tracking snippet
 * sees AI visits and no way of measuring customers is ready. Whether one is
 * ready is the database's answer (conversion_setup_facts, 00617), the same
 * the app's Getting started step and Today line read
 * (web/src/lib/conversion-setup.ts).
 *
 * At most twice per brand: the first summary it fits, then once more at least
 * four weeks later if nothing is set up yet, then never. Each send is kept in
 * notification_sends (kind conversion_setup, the brand, subject
 * "<Monday>:<brand>"), so the brand's past weeks are read back from there.
 */

export const SETUP_KIND = 'conversion_setup';

/** The weeks between the first line and the second. */
export const SETUP_GAP_WEEKS = 4;

/** How many times a brand's admins and managers get the line. */
export const SETUP_SENDS = 2;

const DAY_MS = 24 * 60 * 60 * 1000;

const MISSING_TABLE = new Set(['42P01', 'PGRST205']);

/** The line's link: AI Traffic › Revenue ledger, where every way is listed. */
export const SETUP_PATH = '/dashboard/traffic?tab=conversions';

/** The brand's facts (00617): null for a brand that isn't there. */
export async function readSetupFacts(brandId) {
  const { data, error } = await supabaseAdmin.rpc('conversion_setup_facts', {
    p_brand_id: brandId,
  });
  if (error) throw new Error(`conversion_setup_facts: ${error.message}`);
  return data && typeof data === 'object' ? data : null;
}

/** Whether the snippet has seen AI visits and no way of measuring customers is ready. */
export const needsSetup = (facts) => !!facts?.first_visit_at && facts.ready !== true;

/** The admins and managers of the organization among `readers` (the brand's readers). */
export async function managersOf(organizationId, readers) {
  const { data, error } = await supabaseAdmin
    .from('profiles')
    .select('id')
    .eq('organization_id', organizationId)
    .in('role', [...MANAGER_ROLES]);
  if (error) throw new Error(`profiles: ${error.message}`);
  const wanted = new Set(readers);
  return new Set((data ?? []).map((row) => row.id).filter((id) => wanted.has(id)));
}

/** The weeks (their Mondays, "2026-11-16") the brand's line went, oldest first. */
export async function setupWeeks(brandId) {
  const { data, error } = await supabaseAdmin
    .from('notification_sends')
    .select('subject')
    .eq('kind', SETUP_KIND)
    .eq('brand_id', brandId);
  if (error) {
    if (MISSING_TABLE.has(error.code)) return [];
    throw new Error(`notification_sends: ${error.message}`);
  }
  const weeks = new Set((data ?? []).map((row) => String(row.subject).split(':')[0]));
  return [...weeks].sort();
}

/**
 * Whether the line goes this week (`monday`), from the weeks it went: always
 * the week it already went in (its other recipients get it too), the first
 * time, and once more SETUP_GAP_WEEKS or more after the first; never after.
 */
export function setupLineDue(weeks, monday) {
  if (weeks.includes(monday)) return weeks.length <= SETUP_SENDS;
  if (weeks.length === 0) return true;
  if (weeks.length >= SETUP_SENDS) return false;
  const gap = (Date.parse(monday) - Date.parse(weeks[0])) / DAY_MS;
  return gap >= SETUP_GAP_WEEKS * 7;
}

/**
 * The brand's line this week, or null: `{ visits, managers }`, the AI visits
 * of the week and who among `readers` gets it. Reads only what it needs, in
 * this order: the facts, the managers, the week's visits (`visitsOf`), the
 * past sends.
 * @param {{ organizationId: string, brandId: string, readers: string[], monday: string, visitsOf: () => Promise<number> }} brand
 */
export async function setupLineFor({ organizationId, brandId, readers, monday, visitsOf }) {
  if (readers.length === 0) return null;
  if (!needsSetup(await readSetupFacts(brandId))) return null;
  const managers = await managersOf(organizationId, readers);
  if (managers.size === 0) return null;
  // A line about no visit says nothing.
  const visits = await visitsOf();
  if (!(visits > 0)) return null;
  if (!setupLineDue(await setupWeeks(brandId), monday)) return null;
  return { visits, managers };
}

/** Keeps that the person got the brand's line this week (`monday`). */
export async function markSetupSent({ userId, brandId, monday }) {
  const send = { kind: SETUP_KIND, userId, brandId, subject: `${monday}:${brandId}` };
  if (await claimSend(send)) await markSent(send);
}
