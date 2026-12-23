import supabaseAdmin from '../config/supabase.js';
import { deleteBrand } from './brand-delete.js';
import { sendEmail } from './email.js';
import { DEFAULT_LOCALE, translator, uiLanguagesOf } from './i18n.js';
import { logger } from './logger.js';
import { appOrigin, tagLinks } from './notifications/email-shell.js';
import { emailsOf } from './pulse/audience.js';
import { orgAdmins } from './lifecycle-emails/reads.js';
import { button, heading, lifecycleHtml, paragraph } from './lifecycle-emails/shell.js';

/**
 * Pitch projects (00677, #3644): what the server does with them, each hour.
 *
 *   1. A pitch whose end has passed stops: its brand is paused (tracking
 *      stops; the 00677 guard keeps people from resuming it) and its
 *      brand_pitches row ended, by 'expiry'.
 *   2. Three e-mails, each once per pitch (brand_pitches.*_mailed_at, taken
 *      before sending and given back when nothing went out): ENDING_DAYS
 *      before the end, at the end, and DELETING_DAYS before the deletion.
 *   3. GRACE_DAYS after the end, an unconverted pitch is deleted the way a
 *      person deletes a brand (brand-delete.js: its answers in batches,
 *      then the row), MAX_DELETED a run; its brand_pitches row stays, marked
 *      deleted.
 *
 * A converted pitch has converted_at set and its brand's pitch_expires_at
 * cleared, so it is never touched here. Every write is keyed by the row's
 * own id and organization, and re-checks the brand is still a pitch.
 * Never throws: failures are logged and the next hour tries again.
 */

/** Days before the end the first e-mail goes; also before the deletion. */
export const ENDING_DAYS = 2;
export const DELETING_DAYS = 2;
/** Days between the end and the deletion: web lib/pitch-projects.ts PITCH_GRACE_DAYS. */
export const GRACE_DAYS = 14;
/** Pitches ended, or e-mailed of each kind, per run at most. */
export const MAX_ROWS = 200;
/** Pitches deleted per run at most: each deletes a brand's answers. */
export const MAX_DELETED = 20;

const DAY_MS = 24 * 60 * 60 * 1000;
const PITCH_COLUMNS =
  'id, organization_id, brand_id, brand_name, created_by, expires_at, ended_at, ended_by';

export const MAIL_KINDS = Object.freeze(['ending', 'ended', 'deleting']);
const MAIL_COLUMN = Object.freeze({
  ending: 'ending_mailed_at',
  ended: 'ended_mailed_at',
  deleting: 'deleting_mailed_at',
});

/** "January 5", in the person's language, in UTC. */
export function dateIn(iso, locale = DEFAULT_LOCALE) {
  const options = { month: 'long', day: 'numeric', timeZone: 'UTC' };
  try {
    return new Date(iso).toLocaleDateString(locale, options);
  } catch {
    return new Date(iso).toLocaleDateString(DEFAULT_LOCALE, options);
  }
}

export const deletesAt = (expiresAt) =>
  new Date(new Date(expiresAt).getTime() + GRACE_DAYS * DAY_MS).toISOString();

/**
 * One of the three e-mails, in the reader's language: the brand, the day
 * that matters (its end, or its deletion) and a link to the app, where
 * Convert to brand is.
 * @param {'ending'|'ended'|'deleting'} kind
 * @param {{ brand: string, expiresAt: string }} pitch
 * @param {string} [locale]
 * @returns {{ subject: string, html: string }}
 */
export function renderPitchEmail(kind, pitch, locale = DEFAULT_LOCALE) {
  const t = translator(locale);
  const k = (key, values) => t(`pitchProjects.${kind}.${key}`, values);
  const values = {
    brand: pitch.brand,
    date: dateIn(kind === 'ending' ? pitch.expiresAt : deletesAt(pitch.expiresAt), locale),
  };
  const url = `${appOrigin()}/dashboard`;
  const body =
    heading(k('title', values)) +
    paragraph(k('body', values)) +
    paragraph(t('pitchProjects.convert')) +
    button(t('pitchProjects.button'), url, { bottom: 4 });
  return {
    subject: k('subject', values),
    html: lifecycleHtml({
      preheader: k('title', values),
      body,
      why: t('pitchProjects.why'),
      links: [{ label: t('pitchProjects.open'), url }],
    }),
  };
}

/**
 * Who hears about a pitch: whoever started it, if still in the workspace,
 * and the workspace's admins, who can convert it.
 */
async function recipientsOf(db, pitch) {
  const ids = new Set(await orgAdmins(pitch.organization_id));
  if (pitch.created_by) {
    const { data } = await db
      .from('profiles')
      .select('id')
      .eq('id', pitch.created_by)
      .eq('organization_id', pitch.organization_id)
      .maybeSingle();
    if (data?.id) ids.add(data.id);
  }
  return [...ids];
}

/** Take one e-mail of a pitch, only if nobody has: true when this run sends it. */
async function claim(db, pitch, kind, now) {
  const column = MAIL_COLUMN[kind];
  const { data, error } = await db
    .from('brand_pitches')
    .update({ [column]: now.toISOString() })
    .eq('id', pitch.id)
    .eq('organization_id', pitch.organization_id)
    .is(column, null)
    .select('id');
  if (error) throw new Error(`brand_pitches claim: ${error.message}`);
  return (data ?? []).length > 0;
}

async function release(db, pitch, kind) {
  const column = MAIL_COLUMN[kind];
  const { error } = await db
    .from('brand_pitches')
    .update({ [column]: null })
    .eq('id', pitch.id)
    .eq('organization_id', pitch.organization_id);
  if (error) logger.warn({ err: error, pitchId: pitch.id }, '[pitch] e-mail claim not given back');
}

/**
 * Send one e-mail of a pitch to its people, each in their language. 'sent',
 * or 'skipped' when it was taken already or nothing went out (then given
 * back, for the next run).
 */
export async function mailPitch(
  pitch,
  kind,
  { db = supabaseAdmin, now = new Date(), send = sendEmail } = {},
) {
  if (!process.env.RESEND_API_KEY || !process.env.RESEND_FROM_EMAIL) return 'skipped';
  if (!(await claim(db, pitch, kind, now))) return 'skipped';
  let sent = false;
  try {
    const people = await recipientsOf(db, pitch);
    const languages = await uiLanguagesOf(people);
    for (const userId of people) {
      const [address] = await emailsOf([userId]);
      if (!address) continue;
      const message = renderPitchEmail(
        kind,
        { brand: pitch.brand_name, expiresAt: pitch.expires_at },
        languages.get(userId),
      );
      const ok = await send({
        to: [address],
        subject: message.subject,
        html: tagLinks(message.html, `pitch_${kind}`),
      });
      sent = sent || Boolean(ok);
    }
  } finally {
    if (!sent) await release(db, pitch, kind);
  }
  return sent ? 'sent' : 'skipped';
}

/** Pitches neither converted nor deleted, filtered by the caller. */
function openPitches(db) {
  return db
    .from('brand_pitches')
    .select(PITCH_COLUMNS)
    .is('converted_at', null)
    .is('deleted_at', null)
    .not('brand_id', 'is', null);
}

/** Whether the brand is still this pitch: in its organization, not converted. */
async function stillPitch(db, pitch) {
  const { data, error } = await db
    .from('brands')
    .select('id, pitch_expires_at')
    .eq('id', pitch.brand_id)
    .eq('organization_id', pitch.organization_id)
    .maybeSingle();
  if (error) throw new Error(`brands: ${error.message}`);
  return Boolean(data?.pitch_expires_at);
}

/** 1. Stop the pitches whose end has passed. The ones ended. */
async function endExpired(db, now) {
  const { data, error } = await openPitches(db)
    .is('ended_at', null)
    .lte('expires_at', now.toISOString())
    .order('expires_at', { ascending: true })
    .limit(MAX_ROWS);
  if (error) throw new Error(`brand_pitches: ${error.message}`);
  const ended = [];
  for (const pitch of data ?? []) {
    try {
      const { error: pauseError } = await db
        .from('brands')
        .update({ is_active: false })
        .eq('id', pitch.brand_id)
        .eq('organization_id', pitch.organization_id)
        .not('pitch_expires_at', 'is', null)
        .lte('pitch_expires_at', now.toISOString());
      if (pauseError) throw new Error(pauseError.message);
      const { data: marked, error: markError } = await db
        .from('brand_pitches')
        .update({ ended_at: now.toISOString(), ended_by: 'expiry' })
        .eq('id', pitch.id)
        .eq('organization_id', pitch.organization_id)
        .is('ended_at', null)
        .select('id');
      if (markError) throw new Error(markError.message);
      if ((marked ?? []).length > 0) {
        ended.push({ ...pitch, ended_at: now.toISOString(), ended_by: 'expiry' });
      }
    } catch (err) {
      logger.error({ err, pitchId: pitch.id }, '[pitch] not ended');
    }
  }
  return ended;
}

/** 2. The e-mails due now, of one kind. */
async function due(db, kind, now) {
  const at = (days) => new Date(now.getTime() + days * DAY_MS).toISOString();
  let query = openPitches(db).is(MAIL_COLUMN[kind], null);
  if (kind === 'ending') {
    query = query
      .is('ended_at', null)
      .gt('expires_at', now.toISOString())
      .lte('expires_at', at(ENDING_DAYS));
  } else if (kind === 'ended') {
    // Only the ones that ran out; a pitch staff ended is said by staff.
    query = query.eq('ended_by', 'expiry').not('ended_at', 'is', null);
  } else {
    query = query.not('ended_at', 'is', null).lte('expires_at', at(DELETING_DAYS - GRACE_DAYS));
  }
  const { data, error } = await query.order('expires_at', { ascending: true }).limit(MAX_ROWS);
  if (error) throw new Error(`brand_pitches: ${error.message}`);
  return data ?? [];
}

/** 3. Delete the pitches GRACE_DAYS past their end. The ones deleted. */
async function deleteOld(db, now, remove) {
  const cutoff = new Date(now.getTime() - GRACE_DAYS * DAY_MS).toISOString();
  const { data, error } = await openPitches(db)
    .not('ended_at', 'is', null)
    .lte('expires_at', cutoff)
    .order('expires_at', { ascending: true })
    .limit(MAX_DELETED);
  if (error) throw new Error(`brand_pitches: ${error.message}`);
  let deleted = 0;
  for (const pitch of data ?? []) {
    try {
      if (!(await stillPitch(db, pitch))) continue;
      await remove(pitch.brand_id);
      const { error: markError } = await db
        .from('brand_pitches')
        .update({ deleted_at: now.toISOString() })
        .eq('id', pitch.id)
        .eq('organization_id', pitch.organization_id);
      if (markError) throw new Error(markError.message);
      deleted++;
    } catch (err) {
      logger.error({ err, pitchId: pitch.id }, '[pitch] not deleted');
    }
  }
  return deleted;
}

/**
 * The hourly run: end, e-mail, delete. Returns what it did, for the log and
 * the tests.
 * @param {{ db?: object, now?: Date, remove?: (brandId: string) => Promise<void>,
 *   mail?: typeof mailPitch }} [options]
 */
export async function sweepPitchProjects({
  db = supabaseAdmin,
  now = new Date(),
  remove = deleteBrand,
  mail = mailPitch,
} = {}) {
  const done = { ended: 0, mailed: 0, deleted: 0 };
  try {
    done.ended = (await endExpired(db, now)).length;
    for (const kind of MAIL_KINDS) {
      for (const pitch of await due(db, kind, now)) {
        try {
          if (!(await stillPitch(db, pitch))) continue;
          if ((await mail(pitch, kind, { db, now })) === 'sent') done.mailed++;
        } catch (err) {
          logger.error({ err, pitchId: pitch.id, kind }, '[pitch] e-mail not sent');
        }
      }
    }
    done.deleted = await deleteOld(db, now, remove);
  } catch (err) {
    logger.error({ err }, '[pitch] sweep failed');
  }
  if (done.ended || done.mailed || done.deleted) logger.info(done, '[pitch] sweep');
  return done;
}
