/**
 * Webhook delivery history (#3468, 00682): what the Webhook Settings dialog
 * lists, and how a row reads. The API keeps a brand's last 200 sends of 30
 * days; the dialog shows the latest 20.
 */

/** How many sends the dialog lists. */
export const WEBHOOK_DELIVERY_LIST_LIMIT = 20;

/** How long sends are kept (record_webhook_delivery trims older ones). */
export const WEBHOOK_DELIVERY_DAYS = 30;

export interface WebhookDeliverySummary {
  id: string;
  event: string;
  /** The webhook's HTTP status; null when it gave no answer. */
  statusCode: number | null;
  /** Why it got no answer (a timeout, a refused address…). */
  error: string | null;
  durationMs: number | null;
  createdAt: string;
  /** A resend of an earlier send. */
  isRedelivery: boolean;
}

export interface WebhookDeliveryDetail extends WebhookDeliverySummary {
  urlHost: string | null;
  /** The body as sent; null when it was too large to keep. */
  payload: string | null;
  /** The start of the answer (2,000 characters). */
  responseExcerpt: string | null;
  /** The X-Ansvisor-Delivery id it carried: the first send's, for a resend. */
  deliveryKey: string;
}

export interface WebhookDeliveryRow {
  id: string;
  event: string;
  status_code: number | null;
  error: string | null;
  duration_ms: number | null;
  created_at: string;
  redelivery_of: string | null;
  url_host?: string | null;
  payload?: string | null;
  response_excerpt?: string | null;
}

export function toDeliverySummary(row: WebhookDeliveryRow): WebhookDeliverySummary {
  return {
    id: row.id,
    event: row.event,
    statusCode: row.status_code,
    error: row.error,
    durationMs: row.duration_ms,
    createdAt: row.created_at,
    isRedelivery: row.redelivery_of != null,
  };
}

export function toDeliveryDetail(row: WebhookDeliveryRow): WebhookDeliveryDetail {
  return {
    ...toDeliverySummary(row),
    urlHost: row.url_host ?? null,
    payload: row.payload ?? null,
    responseExcerpt: row.response_excerpt ?? null,
    deliveryKey: row.redelivery_of ?? row.id,
  };
}

/** A 2xx answer: the webhook took it. */
export function deliverySucceeded(delivery: Pick<WebhookDeliverySummary, 'statusCode'>): boolean {
  return delivery.statusCode != null && delivery.statusCode >= 200 && delivery.statusCode < 300;
}

/** The body, indented for reading; as sent when it isn't JSON. */
export function prettyPayload(payload: string): string {
  try {
    return JSON.stringify(JSON.parse(payload), null, 2);
  } catch {
    return payload;
  }
}

/** The cut-off for the list: sends from the last 30 days. */
export function deliveriesSince(now: Date = new Date()): string {
  return new Date(now.getTime() - WEBHOOK_DELIVERY_DAYS * 24 * 60 * 60 * 1000).toISOString();
}
