import { hasFeature } from '../config/plans.js';
import { recordActivity } from './activity-log.js';
import logger from './logger.js';
import { PlanLimitError, getOrgPlan } from './plan-guard.js';

/**
 * How a workspace is used, in its activity log (#3891), for what runs here:
 * Site Audits a person starts, exports sent to their own Google Sheets, Docs
 * or Notion, and data imported. The web app writes the rest
 * (web/src/lib/activity-log/usage.ts, and the kinds in transfers.ts).
 *
 * Kinds and counts alone: never an address, a title, a file's name or what
 * is in it. Written on the plans with the log, as the web app's are. None of
 * these throws, and none is waited for: callers `void` them, so what a
 * person does is as fast, and ends the same, with the row or without it.
 */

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
