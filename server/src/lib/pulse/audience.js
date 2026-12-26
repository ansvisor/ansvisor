import supabaseAdmin from '../../config/supabase.js';
import { logger } from '../logger.js';
import { brandOutsiders, brandReaders } from '../access.js';

/**
 * Who chose what for a brand's e-mails (Settings › Notifications, "Your
 * e-mails", 00554). Each person saves their own choices; until they do, the
 * brand's Pulse settings (pulse_settings) decide for them as before, so the
 * senders mail them exactly what they got before 00554.
 *
 *   * savers: everyone in the workspace who saved a choice for the kind,
 *     whether or not they can see the brand. The brand's list no longer
 *     speaks for them (withoutSavers).
 *   * people: those of them who can see the brand (brand access), each with
 *     their choice for it: the brand's own row, else All my brands.
 *
 * A teammate who hasn't saved counts as having chosen Off (owner
 * 2026-12-25, #3817): every optional e-mail starts off, the brand's list
 * included, until they turn it on. The brand's list still reaches its
 * outside recipients (outsideAddresses).
 */

/** A database without 00554 yet: nobody has saved, everyone is carried over (as before 00554). */
const MISSING_TABLE = new Set(['42P01', 'PGRST205']);

/**
 * @param {string} organizationId
 * @param {string} brandId
 * @param {'daily_pulse'|'traffic_digest'} kind
 * @returns {Promise<{ savers: Set<string>, people: Map<string, string> }>}
 */
export async function brandChoices(organizationId, brandId, kind) {
  const { data, error } = await supabaseAdmin
    .from('notification_preferences')
    .select('user_id, brand_id, frequency')
    .eq('organization_id', organizationId)
    .eq('kind', kind);
  if (error) {
    if (MISSING_TABLE.has(error.code)) {
      logger.warn({ code: error.code }, '[notifications] no notification_preferences table yet');
      return { savers: new Set(), people: new Map() };
    }
    throw new Error(`notification_preferences: ${error.message}`);
  }
  const rows = data ?? [];
  const all = new Map();
  const own = new Map();
  for (const row of rows) {
    if (row.brand_id === null) all.set(row.user_id, row.frequency);
    else if (row.brand_id === brandId) own.set(row.user_id, row.frequency);
  }
  const savers = new Set(rows.map((row) => row.user_id));
  const readers = await brandReaders(organizationId, [brandId]);
  const people = new Map();
  for (const id of savers) {
    if (!readers.has(id)) continue;
    const choice = own.get(id) ?? all.get(id);
    if (choice) people.set(id, choice);
  }
  for (const id of readers.keys()) {
    if (savers.has(id)) continue;
    savers.add(id);
    people.set(id, 'off');
  }
  return { savers, people };
}

/**
 * Sign-in e-mails read lately, by user id (null: none). A sweep asks for the
 * same people once per brand and frequency; they are read once per
 * EMAIL_TTL_MS instead, LOOKUPS at a time.
 */
const EMAIL_TTL_MS = 10 * 60 * 1000;
const LOOKUPS = 5;
const emailCache = new Map();

/** Forgets the e-mails read so far (tests, and a sweep that must read afresh). */
export function forgetEmails() {
  emailCache.clear();
}

async function emailOf(id, now) {
  const cached = emailCache.get(id);
  if (cached && cached.until > now) return cached.email;
  const { data: authUser } = await supabaseAdmin.auth.admin.getUserById(id);
  const email = authUser?.user?.email ?? null;
  emailCache.set(id, { email, until: now + EMAIL_TTL_MS });
  return email;
}

/** The sign-in e-mail of each of `ids` that has one, in their order. */
export async function emailsOf(ids) {
  const now = Date.now();
  const unique = [...new Set(ids)];
  const found = new Map();
  for (let i = 0; i < unique.length; i += LOOKUPS) {
    const batch = unique.slice(i, i + LOOKUPS);
    const emails = await Promise.all(batch.map((id) => emailOf(id, now)));
    batch.forEach((id, j) => found.set(id, emails[j]));
  }
  return ids.map((id) => found.get(id)).filter(Boolean);
}

export const sameAddress = (address) => String(address).trim().toLowerCase();

/** `addresses` less the savers' own: their choices speak for them now. */
export async function withoutSavers(addresses, savers) {
  if (!savers?.size || addresses.length === 0) return addresses;
  const theirs = new Set((await emailsOf([...savers])).map(sameAddress));
  return addresses.filter((address) => !theirs.has(sameAddress(address)));
}

/** How long after "Your first results are ready" a brand's first Pulse waits. */
export const FIRST_RESULTS_QUIET_MS = 24 * 60 * 60 * 1000;

/**
 * The addresses (lower case) of the organization's people who were sent
 * "Your first results are ready" (first-results-email.js) in the last
 * FIRST_RESULTS_QUIET_MS: a new customer's first day gets that e-mail, not
 * the brand's first Pulse as well. A failed read leaves nobody out, so the
 * Pulse goes as it did before.
 */
export async function justWelcomed(organizationId, now = new Date()) {
  const since = new Date(now.getTime() - FIRST_RESULTS_QUIET_MS).toISOString();
  const { data, error } = await supabaseAdmin
    .from('profiles')
    .select('id')
    .eq('organization_id', organizationId)
    .gte('first_results_emailed_at', since);
  if (error) {
    logger.warn({ code: error.code ?? null }, '[pulse] first-results e-mails not read');
    return new Set();
  }
  const ids = (data ?? []).map((row) => row.id);
  if (ids.length === 0) return new Set();
  return new Set((await emailsOf(ids)).map(sameAddress));
}

/** The ids of the people whose choice is `frequency`. */
export function chose(people, frequency) {
  return [...people].filter(([, choice]) => choice === frequency).map(([id]) => id);
}

/** Addresses once each, whatever their case, in their first spelling. */
export function uniqueAddresses(addresses) {
  const seen = new Set();
  return addresses.filter((address) => {
    const key = sameAddress(address);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/** The Pulse's choices, as web's NOTIFICATION_KIND_SPECS gives them. */
const PULSE_CHOICES = ['daily', 'weekly', 'notable', 'off'];

/**
 * What a teammate who hasn't saved their own choices gets of a brand's Pulse
 * and AI Traffic digest, as web's legacyChoices reads pulse_settings: an
 * empty list is everyone who can see the brand, else only the addresses on
 * it. The Pulse's "When notable", the default, counts as Weekly: it comes in
 * the weekly summary (notifications/weekly-summary.js).
 * @returns {{ pulse: string, traffic: string }}
 */
export function carriedOverChoices(settings, email) {
  const list = settings?.recipients ?? [];
  const listed =
    list.length === 0 ||
    (!!email && list.some((address) => sameAddress(address) === sameAddress(email)));
  const frequency = settings?.frequency ?? 'notable';
  const pulse =
    !listed || !PULSE_CHOICES.includes(frequency)
      ? 'off'
      : frequency === 'notable'
        ? 'weekly'
        : frequency;
  const traffic = pulse !== 'off' && settings?.traffic_digest !== false ? 'weekly' : 'off';
  return { pulse, traffic };
}

/**
 * Each brand reader's Pulse and AI Traffic choices for the brand: their own
 * (00554), Off while they haven't saved one for it (#3817); carriedOverChoices
 * only on a database without 00554.
 * @returns {Promise<Map<string, { pulse: string, traffic: string }>>}
 */
export async function teamChoices(organizationId, brandId, settings) {
  const [pulse, traffic, readers] = await Promise.all([
    brandChoices(organizationId, brandId, 'daily_pulse'),
    brandChoices(organizationId, brandId, 'traffic_digest'),
    brandReaders(organizationId, [brandId]),
  ]);
  const team = new Map();
  for (const id of readers.keys()) {
    const [email] = await emailsOf([id]);
    const carried = carriedOverChoices(settings, email);
    team.set(id, {
      pulse: pulse.savers.has(id) ? (pulse.people.get(id) ?? 'off') : carried.pulse,
      traffic: traffic.savers.has(id) ? (traffic.people.get(id) ?? 'off') : carried.traffic,
    });
  }
  return team;
}

/**
 * Of `addresses`, those of no one in the workspace: a brand's outside
 * recipients (a client, team@), who keep the Pulse and the AI Traffic digest
 * as their own e-mails while the team gets them as it chose.
 */
export async function outsideAddresses(organizationId, brandId, addresses) {
  if (addresses.length === 0) return addresses;
  const [readers, outsiders] = await Promise.all([
    brandReaders(organizationId, [brandId]),
    brandOutsiders(organizationId, brandId),
  ]);
  const members = new Set((await emailsOf([...readers.keys(), ...outsiders])).map(sameAddress));
  return addresses.filter((address) => !members.has(sameAddress(address)));
}
