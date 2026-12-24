/**
 * Citations that dropped after a page's text changed (#3534), as the server
 * sends it (server lib/audit/citation-drop.js describeDrop): on an audit
 * report, and on a lost page of the lost-citations evidence.
 */
export interface AuditCitationDrop {
  /** The audit before the change, and its date: the text changed after it. */
  previousAuditId: string;
  changedAfter: string;
  /** The audit that found the new text, and its date. */
  auditId: string;
  changedBy: string;
  /** Days compared on each side. */
  days: number;
  before: number;
  after: number;
}

/** A drop read from untrusted JSON, or null. */
export function citationDropOf(value: unknown): AuditCitationDrop | null {
  if (!value || typeof value !== 'object') return null;
  const v = value as Record<string, unknown>;
  const text = (k: string) => (typeof v[k] === 'string' && v[k] ? (v[k] as string) : null);
  const count = (k: string) =>
    typeof v[k] === 'number' && Number.isFinite(v[k]) ? (v[k] as number) : null;
  const previousAuditId = text('previousAuditId');
  const auditId = text('auditId');
  const changedAfter = text('changedAfter');
  const changedBy = text('changedBy');
  const days = count('days');
  const before = count('before');
  const after = count('after');
  if (
    !previousAuditId ||
    !auditId ||
    !changedAfter ||
    !changedBy ||
    days === null ||
    before === null ||
    after === null
  )
    return null;
  return { previousAuditId, auditId, changedAfter, changedBy, days, before, after };
}
