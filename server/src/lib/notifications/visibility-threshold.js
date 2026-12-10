import supabaseAdmin from '../../config/supabase.js';
import { computeAiVisibilityScore } from '../../config/visibility-score.js';
import { logger } from '../logger.js';
import { sendEmail } from '../email.js';
import { formatNumberIn, translator, uiLanguagesOf } from '../i18n.js';
import { emailsOf } from '../pulse/audience.js';
import { visibilityAggregates } from '../lifecycle-emails/reads.js';
import { brandAudience, choosing, ofActiveWorkspaces } from './choices.js';
import { claimSend, markSent } from './sends.js';
import { appOrigin, notificationHtml, tagLinks } from './email-shell.js';

/**
 * Visibility score alerts (00607, Settings › Notifications): an Admin or a
 * Manager sets a brand's line out of 100, and once a day this check works
 * out the brand's Visibility score the way Portfolio and Visibility show it,
 * the last seven whole UTC days through ai_visibility_aggregates_daily and
 * computeAiVisibilityScore. No engine query and no model call.
 *
 *   * The score falls below the line: the brand's people who keep
 *     "Visibility score alert" on get one e-mail, and the row's alerted_at
 *     is set.
 *   * It stays below: nothing more, however many days.
 *   * It is back at the line or above: alerted_at is emptied, so the next
 *     fall is told again.
 *   * No answers in the week: nothing changes.
 *
 * The brand claims the fall first (alerted_at, set only where it is empty),
 * then each person's e-mail is claimed (notification_sends, 00556), so two
 * runs at once send it once.
 */

export const KIND = 'visibility_threshold';

/** The days the score covers, today included: Portfolio's "this week". */
export const WINDOW_DAYS = 7;

const DAY_MS = 24 * 60 * 60 * 1000;

/** A database without 00607 yet: no lines, nothing to check. */
const MISSING_TABLE = new Set(['42P01', 'PGRST205']);

const emailReady = () => !!process.env.RESEND_API_KEY && !!process.env.RESEND_FROM_EMAIL;

/** Brand Visibility's Overview, where the score is shown. */
export const visibilityUrl = () => `${appOrigin()}/dashboard/insights`;

/** The last WINDOW_DAYS whole UTC days, today included, as 'YYYY-MM-DD'. */
export function weekDays(now = new Date()) {
  const to = new Date(now).toISOString().slice(0, 10);
  const from = new Date(Date.parse(`${to}T00:00:00Z`) - (WINDOW_DAYS - 1) * DAY_MS)
    .toISOString()
    .slice(0, 10);
  return { from, to };
}

/** The brand's Visibility score over the week; null with no answers. */
export async function weekScore(brandId, now = new Date()) {
  const row = await visibilityAggregates(brandId, weekDays(now));
  return computeAiVisibilityScore({
    answers: Number(row?.answers ?? 0),
    mentionAnswers: Number(row?.mention_answers ?? 0),
    citationAnswers: Number(row?.citation_answers ?? 0),
    positionFactor: row?.position_factor == null ? null : Number(row.position_factor),
  });
}

/**
 * What the check does for a brand's line: 'alert' when the score is below
 * it and no e-mail went for this fall, 'rearm' when it is back at the line
 * or above after one did, else null (nothing to tell, or no score).
 * @param {{ threshold: number|null, alertedAt: string|null, score: number|null }} state
 * @returns {'alert'|'rearm'|null}
 */
export function decide({ threshold, alertedAt, score }) {
  if (score === null || score === undefined || !threshold) return null;
  if (score < threshold) return alertedAt ? null : 'alert';
  return alertedAt ? 'rearm' : null;
}

/**
 * @param {{ brand: string, score: number, threshold: number }} what
 * @param {string} locale
 */
export function renderThresholdEmail({ brand, score, threshold }, locale) {
  const t = translator(locale);
  const values = {
    brand,
    score: formatNumberIn(locale, score, { maximumFractionDigits: 1 }),
    threshold: formatNumberIn(locale, threshold, { maximumFractionDigits: 0 }),
  };
  return {
    subject: t('notifications.threshold.subject', values),
    html: tagLinks(
      notificationHtml({
        title: t('notifications.threshold.title', values),
        lines: [
          t('notifications.threshold.line', values),
          t('notifications.threshold.once', values),
        ],
        button: { label: t('notifications.threshold.button'), url: visibilityUrl() },
        why: t('notifications.threshold.why', values),
        change: t('notifications.change'),
      }),
      KIND,
    ),
  };
}

/**
 * Every line on a brand that isn't the demo's and isn't turned off, with the
 * brand's name. A row whose workspace isn't its brand's is left out.
 */
async function alertLines() {
  const { data, error } = await supabaseAdmin
    .from('brand_visibility_alerts')
    .select(
      'brand_id, organization_id, threshold, alerted_at, brands!inner(name, organization_id, is_demo, is_active)',
    )
    .eq('brands.is_demo', false)
    .eq('brands.is_active', true);
  if (error) {
    if (MISSING_TABLE.has(error.code)) {
      logger.warn({ code: error.code }, '[notifications] no brand_visibility_alerts table yet');
      return [];
    }
    throw new Error(`brand_visibility_alerts: ${error.message}`);
  }
  return (data ?? [])
    .filter((row) => row.brands?.organization_id === row.organization_id)
    .map((row) => ({
      brandId: row.brand_id,
      organizationId: row.organization_id,
      brand: row.brands.name,
      threshold: Number(row.threshold),
      alertedAt: row.alerted_at,
    }));
}

/** Writes the check's result on the brand's row; `onlyArmed` claims a fall (alerted_at empty). */
async function record(line, patch, { onlyArmed = false } = {}) {
  let query = supabaseAdmin
    .from('brand_visibility_alerts')
    .update(patch)
    .eq('brand_id', line.brandId)
    .eq('organization_id', line.organizationId);
  if (onlyArmed) query = query.is('alerted_at', null);
  const { data, error } = await query.select('brand_id');
  if (error) throw new Error(`brand_visibility_alerts: ${error.message}`);
  return (data ?? []).length > 0;
}

/** E-mails the brand's people who keep the alert on, each once for this fall. */
async function tell(line, score, alertedAt) {
  const ids = choosing(await brandAudience(line.organizationId, line.brandId, KIND), 'on');
  if (ids.length === 0) return 0;
  const languages = await uiLanguagesOf(ids);
  const subject = `fall:${line.brandId}:${alertedAt}`;
  let sent = 0;
  for (const id of ids) {
    const [address] = await emailsOf([id]);
    if (!address) continue;
    if (!(await claimSend({ kind: KIND, userId: id, brandId: line.brandId, subject }))) continue;
    const mail = renderThresholdEmail(
      { brand: line.brand, score, threshold: line.threshold },
      languages.get(id),
    );
    if (await sendEmail({ to: [address], subject: mail.subject, html: mail.html })) {
      await markSent({ kind: KIND, userId: id, subject });
      sent += 1;
    }
  }
  return sent;
}

/**
 * The daily check: every line of an active workspace, its brand's score
 * worked out, and the e-mail sent where the score fell below it.
 * @returns {Promise<{ checked: number, alerted: number, rearmed: number, sent: number }>}
 */
export async function sendVisibilityThresholdAlerts(now = new Date()) {
  const result = { checked: 0, alerted: 0, rearmed: 0, sent: 0 };
  if (!emailReady()) return result;
  const lines = await ofActiveWorkspaces(await alertLines());
  const at = new Date(now).toISOString();
  for (const line of lines) {
    try {
      const score = await weekScore(line.brandId, now);
      result.checked += 1;
      const step = decide({ threshold: line.threshold, alertedAt: line.alertedAt, score });
      const seen = { last_score: score, checked_at: at };
      if (step === 'alert') {
        // Another run that claimed this fall first sends it; this one doesn't.
        if (!(await record(line, { ...seen, alerted_at: at }, { onlyArmed: true }))) continue;
        result.alerted += 1;
        result.sent += await tell(line, score, at);
      } else if (step === 'rearm') {
        await record(line, { ...seen, alerted_at: null });
        result.rearmed += 1;
      } else {
        await record(line, seen);
      }
    } catch (err) {
      logger.error(
        { err, brandId: line.brandId },
        '[notifications] Visibility score alert failed for a brand',
      );
    }
  }
  if (result.checked) logger.info(result, '[notifications] Visibility score alerts checked');
  return result;
}
