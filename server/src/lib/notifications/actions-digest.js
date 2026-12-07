import supabaseAdmin from '../../config/supabase.js';
import { logger } from '../logger.js';
import { sendEmail } from '../email.js';
import { formatLocale, translator, uiLanguagesOf } from '../i18n.js';
import { actionCode } from '../action-center/action-code.js';
import { emailsOf } from '../pulse/audience.js';
import { brandAudience, ofActiveWorkspaces } from './choices.js';
import { claimSend, dayKey, markSent } from './sends.js';
import { appOrigin, notificationHtml } from './email-shell.js';

/**
 * Two Action Center e-mails (Settings › Notifications), one per brand, each
 * once (notification_sends, 00556), only for brands the person may see, in
 * their language:
 *
 *   * due_actions, "Overdue and due today": the open actions assigned to the
 *     person whose due date is today or past, every day for Daily summary;
 *     nothing when none.
 *   * weekly_actions, "Weekly action summary": the brand's last seven days,
 *     what was completed, what's open and the next three by priority.
 *
 * Their Weekly choices (Weekly is the default of both) go out on Mondays as
 * sections of the brand's one weekly e-mail (weekly-digest.js), with these
 * readers and lines.
 */

export const DUE_KIND = 'due_actions';
export const WEEKLY_KIND = 'weekly_actions';

/** Still to be done (decision D6: on hold counts as open). */
const OPEN = ['new', 'in_progress', 'on_hold'];

/** The next actions a weekly e-mail names. */
export const NEXT = 3;

const DAY_MS = 24 * 60 * 60 * 1000;

const emailReady = () => !!process.env.RESEND_API_KEY && !!process.env.RESEND_FROM_EMAIL;

export const actionUrl = (id) => `${appOrigin()}/dashboard/action-center/actions?action=${id}`;
export const actionsUrl = () => `${appOrigin()}/dashboard/action-center/actions`;

export const monthDay = (day, locale) =>
  new Date(`${day}T00:00:00Z`).toLocaleDateString(formatLocale(locale), {
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
  });

/** Days from `due` (a date) to `today` (a date): 0 due today, more when late. */
const daysLate = (due, today) =>
  Math.round((Date.parse(`${today}T00:00:00Z`) - Date.parse(`${due}T00:00:00Z`)) / DAY_MS);

/** PostgREST answers at most this many rows a request: longer reads go page by page. */
const PAGE = 1000;

/** Every row of a query, page by page (`query` builds it afresh for each page). */
async function allRows(query, what) {
  const rows = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await query().range(from, from + PAGE - 1);
    if (error) throw new Error(`${what}: ${error.message}`);
    rows.push(...(data ?? []));
    if ((data ?? []).length < PAGE) return rows;
  }
}

/** Each brand of `rows`: brand id → { brandId, brand, organizationId, rows }. */
export function byBrand(rows) {
  const brands = new Map();
  for (const row of rows) {
    const group = brands.get(row.brand_id) ?? {
      brandId: row.brand_id,
      brand: row.brands.name,
      organizationId: row.brands.organization_id,
      rows: [],
    };
    group.rows.push(row);
    brands.set(row.brand_id, group);
  }
  return [...brands.values()];
}

/** One e-mail to one person, once: claimed first, marked sent after. */
async function sendOnce({ kind, userId, brandId, subject, address, mail }) {
  if (!(await claimSend({ kind, userId, brandId, subject }))) return false;
  const sent = await sendEmail({ to: [address], subject: mail.subject, html: mail.html });
  if (sent) await markSent({ kind, userId, subject });
  return sent;
}

// ─── Overdue and due today ──────────────────────────────────────────────────

/**
 * @param {{ brand: string, actions: Array<{ id: string, action_no: number, brand_no?: number|null, category: string, due_date: string }>, today: string }} what
 * @param {string} locale
 */
export function renderDueEmail({ brand, actions, today }, locale) {
  const t = translator(locale);
  const { count, late, items, button } = dueParts({ actions, today }, locale);
  return {
    subject: t('notifications.due.subject', { brand, count, late }),
    html: notificationHtml({
      title: t('notifications.due.title', { count }),
      lines: [t('notifications.due.line', { brand, count, late })],
      items,
      button,
      why: t('notifications.due.why'),
      change: t('notifications.change'),
    }),
  };
}

/** A person's due actions, as both their own e-mail and the weekly e-mail say them. */
export function dueParts({ actions, today }, locale) {
  const t = translator(locale);
  const count = actions.length;
  return {
    count,
    late: actions.filter((a) => a.due_date < today).length,
    items: actions.map((a) =>
      t('notifications.due.item', {
        code: actionCode(a),
        category: t(`notifications.categories.${a.category}`),
        date: monthDay(a.due_date, locale),
        late: daysLate(a.due_date, today),
      }),
    ),
    button: {
      label: t('notifications.due.button', { count }),
      url: count === 1 ? actionUrl(actions[0].id) : actionsUrl(),
    },
  };
}

/** Open assigned actions due today or before, with their brand, the latest due first. */
export async function dueActions(today) {
  return allRows(
    () =>
      supabaseAdmin
        .from('actions')
        .select(
          'id, brand_id, action_no, brand_no, category, due_date, assignee_id, brands!inner(name, organization_id)',
        )
        .in('status', OPEN)
        .not('assignee_id', 'is', null)
        .lte('due_date', today)
        // Nobody is mailed about a demo brand, or one turned off.
        .eq('brands.is_demo', false)
        .eq('brands.is_active', true)
        .order('due_date', { ascending: true })
        .order('id', { ascending: true }),
    'actions',
  );
}

/**
 * Every day, for those who chose Daily summary (Weekly goes in the weekly e-mail).
 * @returns {Promise<number>} e-mails sent
 */
export async function sendDueActions(now = new Date()) {
  if (!emailReady()) return 0;
  const today = dayKey(now);
  let sent = 0;
  for (const group of await ofActiveWorkspaces(byBrand(await dueActions(today)))) {
    try {
      const audience = await brandAudience(group.organizationId, group.brandId, DUE_KIND);
      const assigned = new Map();
      for (const row of group.rows) {
        assigned.set(row.assignee_id, [...(assigned.get(row.assignee_id) ?? []), row]);
      }
      const ids = [...assigned.keys()].filter((id) => audience.has(id));
      const languages = await uiLanguagesOf(ids);
      for (const id of ids) {
        if (audience.get(id) !== 'daily') continue;
        const [address] = await emailsOf([id]);
        if (!address) continue;
        const mail = renderDueEmail(
          { brand: group.brand, actions: assigned.get(id), today },
          languages.get(id),
        );
        const subject = `daily:${today}:${group.brandId}`;
        if (
          await sendOnce({
            kind: DUE_KIND,
            userId: id,
            brandId: group.brandId,
            subject,
            address,
            mail,
          })
        ) {
          sent += 1;
        }
      }
    } catch (err) {
      logger.error(
        { err, brandId: group.brandId },
        '[notifications] due actions failed for a brand',
      );
    }
  }
  return sent;
}

// ─── Weekly action summary ──────────────────────────────────────────────────

/** Each brand's open actions and those completed since `since`. */
export async function weekOfActions(since) {
  return allRows(
    () =>
      supabaseAdmin
        .from('actions')
        .select(
          'id, brand_id, action_no, brand_no, category, status, priority_score, completed_at, brands!inner(name, organization_id)',
        )
        .or(`status.in.(${OPEN.join(',')}),completed_at.gte.${since}`)
        // Nobody is mailed about a demo brand, or one turned off.
        .eq('brands.is_demo', false)
        .eq('brands.is_active', true)
        .order('id', { ascending: true }),
    'actions',
  );
}

/** A brand's week from its rows: completed since `since`, open, and the next by priority. */
export function weekOf(rows, since) {
  const open = rows.filter((a) => OPEN.includes(a.status));
  return {
    completed: rows.filter((a) => a.status === 'completed' && a.completed_at >= since).length,
    open: open.length,
    next: [...open]
      .sort((a, b) => (b.priority_score ?? 0) - (a.priority_score ?? 0))
      .slice(0, NEXT),
  };
}

/** The weekly summary's lines and items. */
export function weekParts({ completed, open, next }, locale) {
  const t = translator(locale);
  return {
    lines: [
      t('notifications.weekly.line', { completed, open }),
      ...(next.length ? [t('notifications.weekly.next')] : []),
    ],
    items: next.map((a) =>
      t('notifications.weekly.item', {
        code: actionCode(a),
        category: t(`notifications.categories.${a.category}`),
      }),
    ),
    button: { label: t('notifications.weekly.button'), url: actionsUrl() },
  };
}
