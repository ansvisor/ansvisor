import { hasFeature } from '../config/plans.js';
import { recordActivity } from './activity-log.js';
import logger from './logger.js';
import { PlanLimitError, getOrgPlan } from './plan-guard.js';

/**
 * How a workspace is used, in its activity log (#3891), for what runs here:
 * content a person has written, content opportunities they accept or dismiss,
 * Site Audits they start, exports sent to their own Google Sheets, Docs
 * or Notion, and data imported. The web app writes the rest
 * (web/src/lib/activity-log/usage.ts, and the kinds in transfers.ts).
 *
 * Kinds and counts alone: never an address, a title, a file's name or what
 * is in it. Written on the plans with the log, as the web app's are. None of
 * these throws, and none is waited for: callers `void` them, so what a
 * person does is as fast, and ends the same, with the row or without it.
 */

/** The header in which the web app says a request comes from Chat or an agent's run (via.ts). */
export const VIA_HEADER = 'x-activity-via';

/** Where a request came from, for its row's details; undefined for the app itself. */
export function viaOf(req) {
  const via = req.headers?.[VIA_HEADER];
  return via === 'chat' || via === 'agent' ? via : undefined;
}

/** Whether the workspace's plan has the log; without an active plan, it hasn't. */
async function logsUsage(orgId) {
  try {
    return hasFeature(await getOrgPlan(orgId), 'audit_log');
  } catch (err) {
    if (err instanceof PlanLimitError) return false;
    throw err;
  }
}

async function logUsage(entry) {
  try {
    if (!(await logsUsage(entry.orgId))) return false;
    return await recordActivity(entry);
  } catch (err) {
    logger.error({ action: entry.action, err }, '[activity-log] usage not written');
    return false;
  }
}

/**
 * Site Audits a person started, one row a start: how many pages, and the
 * audit itself for one. Nothing for none (each page's audit was running).
 * @param {{ orgId: string, brandId: string, actorId: string, auditIds: string[] }} start
 */
export async function logAuditsStarted({ orgId, brandId, actorId, auditIds }) {
  if (auditIds.length === 0) return false;
  return logUsage({
    orgId,
    brandId,
    actorId,
    action: 'site_audit.started',
    target: { type: 'site_audit', id: auditIds.length === 1 ? auditIds[0] : null },
    details: { count: auditIds.length },
  });
}

/**
 * An export sent to an app of the person's own: which app, and a table's rows.
 * @param {{ orgId: string, brandId: string, actorId: string,
 *   app: 'google-sheets' | 'google-docs' | 'notion', rows?: number }} sent
 */
export async function logExportSent({ orgId, brandId, actorId, app, rows }) {
  return logUsage({
    orgId,
    brandId,
    actorId,
    action: 'export.sent',
    details: { app, rows },
  });
}

/**
 * Data imported: its kind and how many rows.
 * @param {{ orgId: string, brandId: string, actorId: string | null,
 *   kind: 'keywords' | 'business_hub' | 'bot_logs', rows: number }} added
 */
export async function logImport({ orgId, brandId, actorId, kind, rows }) {
  return logUsage({ orgId, brandId, actorId, action: 'import.added', details: { kind, rows } });
}

/**
 * Content a person had written: its kind and how many (pages with FAQs, ad
 * drafts, suggested edits), and the draft for one. Nothing for none.
 * @param {{ orgId: string, brandId: string, actorId: string,
 *   kind: 'page' | 'optimization' | 'edits' | 'brief' | 'faqs' | 'ads',
 *   count?: number, draftId?: string | null, via?: 'chat' | 'agent' }} written
 */
export async function logContentWritten({
  orgId,
  brandId,
  actorId,
  kind,
  count = 1,
  draftId = null,
  via,
}) {
  if (!(count > 0)) return false;
  return logUsage({
    orgId,
    brandId,
    actorId,
    action: 'content.written',
    ...(draftId ? { target: { type: 'draft', id: draftId } } : {}),
    details: { kind, count, via },
  });
}

/** An opportunity nobody has decided on yet, or one dismissed before. */
const UNDECIDED = ['new', 'reviewed', 'dismissed'];
/** Taken up: sent out or to the Action Center, being written, or done. */
const TAKEN_UP = ['sent', 'in_progress', 'done'];

/** What moving an opportunity from one status to another decides; null for nothing new. */
export function opportunityDecision(from, to) {
  if (to === 'dismissed') return from === 'dismissed' ? null : 'dismissed';
  return TAKEN_UP.includes(to) && UNDECIDED.includes(from) ? 'accepted' : null;
}

/**
 * Content opportunities a person accepted or dismissed, one row an action
 * and brand, with how many. `from`: each one's brand and status before;
 * those decided already count for nothing.
 * @param {{ orgId: string, actorId: string, from: { brand_id: string, status: string }[],
 *   to: string, via?: 'chat' | 'agent' }} change
 */
export async function logOpportunities({ orgId, actorId, from, to, via }) {
  const counts = new Map();
  for (const row of from) {
    if (opportunityDecision(row.status, to)) {
      counts.set(row.brand_id, (counts.get(row.brand_id) ?? 0) + 1);
    }
  }
  const decision = to === 'dismissed' ? 'dismissed' : 'accepted';
  const written = await Promise.all(
    [...counts].map(([brandId, count]) =>
      logUsage({
        orgId,
        brandId,
        actorId,
        action: `suggestion.${decision}`,
        details: { kind: 'opportunity', count, via },
      }),
    ),
  );
  return written.some(Boolean);
}
