import { logger } from '../logger.js';
import { sendEmail } from '../email.js';
import { translator, uiLanguagesOf } from '../i18n.js';
import { emailsOf } from '../pulse/audience.js';
import { brandAudience, ofActiveWorkspaces } from './choices.js';
import { claimSend, dayKey, markSent, weekKey } from './sends.js';
import { digestHtml } from './email-shell.js';
import {
  DUE_KIND,
  WEEKLY_KIND,
  byBrand,
  dueActions,
  dueParts,
  weekOf,
  weekOfActions,
  weekParts,
} from './actions-digest.js';
import { KIND as DRAFTS_KIND, draftsParts, waitingByBrand } from './drafts-review.js';

/**
 * A brand's one weekly e-mail (Mondays, UTC): every notification a person set
 * to Weekly for the brand, as sections of one e-mail instead of one e-mail
 * each. Each section has the lines its own e-mail has:
 *
 *   1. due_actions: the actions assigned to the person that are due or late;
 *   2. drafts_review: the drafts in review, the first few named;
 *   3. weekly_actions: the brand's week in the Action Center.
 *
 * A section shows only when the person chose Weekly for it and it has
 * something to say; with no section, no e-mail. Daily choices keep their own
 * daily e-mails. Each person gets a brand's week once (notification_sends).
 */

export const KIND = 'weekly_digest';

/** The drafts a weekly e-mail names; the rest are counted. */
export const DRAFTS_LISTED = 3;

const DAY_MS = 24 * 60 * 60 * 1000;

const emailReady = () => !!process.env.RESEND_API_KEY && !!process.env.RESEND_FROM_EMAIL;

/**
 * @param {{ brand: string, today: string, due?: object[] | null, drafts?: object[] | null, week?: { completed: number, open: number, next: object[] } | null }} what
 *   the sections this person gets; a missing one is left out
 * @param {string} locale
 */
export function renderWeeklyDigest(
  { brand, today, due = null, drafts = null, week = null },
  locale,
) {
  const t = translator(locale);
  const sections = [];
  const lead = [];
  if (due?.length) {
    const parts = dueParts({ actions: due, today }, locale);
    lead.push(t('notifications.digest.leadDue', { count: parts.count }));
    sections.push({
      heading: t('notifications.due.title', { count: parts.count }),
      lines: [t('notifications.due.line', { brand, count: parts.count, late: parts.late })],
      items: parts.items,
      button: parts.button,
    });
  }
  if (drafts?.length) {
    const parts = draftsParts({ drafts, listed: DRAFTS_LISTED }, locale);
    lead.push(t('notifications.digest.leadDrafts', { count: drafts.length }));
    sections.push({
      heading: t('notifications.drafts.title', { count: drafts.length }),
      lines: [],
      items: parts.items,
      button: parts.button,
    });
  }
  if (week) {
    const parts = weekParts(week, locale);
    lead.push(t('notifications.digest.leadWeek', { count: week.completed }));
    sections.push({ heading: t('notifications.digest.week'), ...parts });
  }
  return {
    subject: t('notifications.digest.subject', { brand }),
    html: digestHtml({
      title: t('notifications.digest.title', { brand }),
      lead: lead.join(' '),
      sections,
      why: t('notifications.digest.why', { brand }),
      change: t('notifications.change'),
    }),
  };
}

/** Each brand with something for the week: brand id → its due actions, drafts and actions. */
function brandsOf({ due, drafts, week }) {
  const brands = new Map();
  const groupOf = (group) => {
    const known = brands.get(group.brandId) ?? {
      brandId: group.brandId,
      brand: group.brand,
      organizationId: group.organizationId,
      due: [],
      drafts: [],
      week: [],
    };
    brands.set(group.brandId, known);
    return known;
  };
  for (const group of byBrand(due)) groupOf(group).due = group.rows;
  for (const group of drafts) groupOf(group).drafts = group.drafts;
  for (const group of byBrand(week)) groupOf(group).week = group.rows;
  return [...brands.values()];
}

/**
 * Mondays (UTC): each brand's week, one e-mail per person.
 * @returns {Promise<number>} e-mails sent
 */
export async function sendWeeklyDigests(now = new Date()) {
  if (!emailReady() || new Date(now).getUTCDay() !== 1) return 0;
  const today = dayKey(now);
  const since = new Date(new Date(now) - 7 * DAY_MS).toISOString();
  const key = `weekly:${weekKey(now)}`;
  const groups = brandsOf({
    due: await dueActions(today),
    drafts: await waitingByBrand(),
    week: await weekOfActions(since),
  });
  let sent = 0;
  for (const group of await ofActiveWorkspaces(groups)) {
    try {
      const [dueChoices, draftChoices, weekChoices] = await Promise.all([
        brandAudience(group.organizationId, group.brandId, DUE_KIND),
        brandAudience(group.organizationId, group.brandId, DRAFTS_KIND),
        brandAudience(group.organizationId, group.brandId, WEEKLY_KIND),
      ]);
      const week = group.week.length ? weekOf(group.week, since) : null;
      const sectionsOf = (id) => ({
        due:
          dueChoices.get(id) === 'weekly'
            ? group.due.filter((action) => action.assignee_id === id)
            : null,
        drafts: draftChoices.get(id) === 'weekly' ? group.drafts : null,
        week: weekChoices.get(id) === 'weekly' ? week : null,
      });
      // Brand access is the same for all three kinds: anyone in one map may see the brand.
      const ids = [...weekChoices.keys()].filter((id) => {
        const s = sectionsOf(id);
        return !!(s.due?.length || s.drafts?.length || s.week);
      });
      const languages = await uiLanguagesOf(ids);
      for (const id of ids) {
        const [address] = await emailsOf([id]);
        if (!address) continue;
        const subject = `${key}:${group.brandId}`;
        if (!(await claimSend({ kind: KIND, userId: id, brandId: group.brandId, subject })))
          continue;
        const mail = renderWeeklyDigest(
          { brand: group.brand, today, ...sectionsOf(id) },
          languages.get(id),
        );
        if (await sendEmail({ to: [address], subject: mail.subject, html: mail.html })) {
          await markSent({ kind: KIND, userId: id, subject });
          sent += 1;
        }
      }
    } catch (err) {
      logger.error(
        { err, brandId: group.brandId },
        '[notifications] weekly e-mail failed for a brand',
      );
    }
  }
  return sent;
}
