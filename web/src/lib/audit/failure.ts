import { siteConfig } from '@/config/site';

/**
 * Why a Site Audit couldn't read its page, from the error the API kept on
 * the audit: the server's buildAuditContext (server/src/lib/audit/context.js)
 * says "Failed to fetch page (status N)", with the status the site answered
 * (0 when it never did). A bot wall's answer (401, 403, 405, 406, 429, 503,
 * as the audit's fetcher reads one) is "blocked": the site turned our reader
 * away, and letting AnsvisorBot in fixes it. 404 and 410 are a page that
 * isn't there; no answer, or a server error, is a site that didn't answer.
 * Anything else ("cut short", a page nested too deeply) is told as it was
 * kept.
 */
export type AuditFailure = 'blocked' | 'notFound' | 'noAnswer' | 'other';

const BLOCKED = new Set([401, 403, 405, 406, 429, 503]);
const NOT_FOUND = new Set([404, 410]);
const FETCH_FAILED = /Failed to fetch page \(status (\d+)\)/;

/** How to let AnsvisorBot through a firewall or bot protection (the docs' guide). */
export const ANSVISOR_BOT_GUIDE = `${siteConfig.links.docs}/guides/ansvisor-bot`;

export function auditFailure(error: string | null | undefined): AuditFailure {
  const match = error ? FETCH_FAILED.exec(error) : null;
  if (!match) return 'other';
  const status = Number(match[1]);
  if (BLOCKED.has(status)) return 'blocked';
  if (NOT_FOUND.has(status)) return 'notFound';
  if (status === 0 || status >= 500) return 'noAnswer';
  return 'other';
}
