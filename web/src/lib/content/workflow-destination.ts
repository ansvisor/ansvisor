/**
 * Where Send to workflow posts an opportunity (UX-02), as the browser may see
 * it: whether a webhook is ready for it, and only the host of its address.
 * The full URL can carry a token in its path or query, and the secret never
 * leaves the server.
 */
export interface WorkflowDestination {
  /**
   * An active webhook that takes "Opportunity sent" events, the two things
   * the API checks before it sends one.
   */
  ready: boolean;
  /** The webhook address's host name, e.g. hooks.zapier.com; null when unreadable. */
  host: string | null;
}

/** The event a sent opportunity goes out as (the API's send-webhook routes). */
export const OPPORTUNITY_SENT_EVENT = 'opportunity.sent';

/** The host name of a webhook address, never its path, query or credentials. */
export function webhookHost(url: string | null | undefined): string | null {
  if (!url) return null;
  try {
    const host = new URL(url.trim()).hostname;
    return host || null;
  } catch {
    return null;
  }
}

/** A brand's webhook row as Send to workflow reads it; no row is no workflow. */
export function workflowDestination(
  row: { webhook_url: string | null; is_active: boolean | null; events: string[] | null } | null,
): WorkflowDestination {
  if (!row) return { ready: false, host: null };
  return {
    ready: row.is_active === true && (row.events ?? []).includes(OPPORTUNITY_SENT_EVENT),
    host: webhookHost(row.webhook_url),
  };
}
