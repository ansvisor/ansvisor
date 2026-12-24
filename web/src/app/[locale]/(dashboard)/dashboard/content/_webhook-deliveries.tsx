'use client';

import { useCallback, useEffect, useState } from 'react';
import { useFormatter, useTranslations } from 'next-intl';
import { CheckCircle2, ChevronLeft, ChevronRight, RefreshCw, XCircle } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { LoadingDots } from '@/components/ui/loading-dots';
import { useUpgradeGate } from '@/components/providers/upgrade-gate';
import {
  getWebhookDeliveries,
  getWebhookDelivery,
  resendWebhookDelivery,
  type WebhookResendResult,
} from '@/lib/actions/content';
import {
  deliverySucceeded,
  prettyPayload,
  type WebhookDeliveryDetail,
  type WebhookDeliverySummary,
} from '@/lib/content/webhook-deliveries';
import { cn } from '@/lib/utils';

/** The event names the settings list, as labels (content.webhook). */
const EVENT_LABELS: Record<string, string> = {
  'opportunity.sent': 'eventOpportunitySent',
  'daily_pulse.created': 'eventDailyPulseCreated',
  'action_task.sent': 'eventActionTaskSent',
  'content_draft.sent': 'eventContentDraftSent',
  'tracking_run.completed': 'eventTrackingRunCompleted',
  'change_alert.detected': 'eventChangeAlertDetected',
};

/** The secret is never kept; the request shows where it went. */
const MASKED_SECRET = '••••••••';

interface WebhookDeliveriesProps {
  brandId: string;
  /** Admins and managers can resend (the API checks it too). */
  canResend: boolean;
  /** The saved webhook is on: a resend goes to it. */
  webhookActive: boolean;
}

/**
 * Webhook Settings › Delivery history (#3468): the brand's last 20 sends,
 * one's request and answer, and Resend.
 */
export function WebhookDeliveries({ brandId, canResend, webhookActive }: WebhookDeliveriesProps) {
  const t = useTranslations('content.webhook');
  const th = useTranslations('content.webhook.history');
  const tFailure = useTranslations('apiFailure');
  const tActions = useTranslations('readOnly.actions');
  const format = useFormatter();
  const { guard } = useUpgradeGate();

  const [deliveries, setDeliveries] = useState<WebhookDeliverySummary[] | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [detail, setDetail] = useState<WebhookDeliveryDetail | null>(null);
  const [openingId, setOpeningId] = useState<string | null>(null);
  const [resendingId, setResendingId] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoadFailed(false);
    try {
      setDeliveries(await getWebhookDeliveries(brandId));
    } catch (err) {
      console.error('Load webhook deliveries failed:', err);
      setLoadFailed(true);
      setDeliveries([]);
    }
  }, [brandId]);

  useEffect(() => {
    void load();
  }, [load]);

  const eventLabel = (event: string) => (EVENT_LABELS[event] ? t(EVENT_LABELS[event]) : event);
  const when = (iso: string) =>
    format.dateTime(new Date(iso), {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  const duration = (ms: number | null) =>
    ms == null ? '' : th('durationMs', { ms: format.number(ms) });

  const open = async (id: string) => {
    setOpeningId(id);
    try {
      const found = await getWebhookDelivery(brandId, id);
      if (found) setDetail(found);
      else toast.error(th('detailError'));
    } catch (err) {
      console.error('Load webhook delivery failed:', err);
      toast.error(th('detailError'));
    } finally {
      setOpeningId(null);
    }
  };

  const resendMessage = (result: WebhookResendResult) => {
    if (result.success) return th('resent', { status: result.status });
    if (result.failure === 'forbidden') return th('resendForbidden');
    if (result.failure === 'webhook_inactive') return th('resendInactive');
    if (result.failure === 'payload_not_kept') return th('payloadNotKept');
    if (result.failure) return tFailure(result.failure);
    return th('resendFailed', { error: result.error || `HTTP ${result.status}` });
  };

  const resend = async (id: string) => {
    setResendingId(id);
    try {
      const result = await resendWebhookDelivery(brandId, id);
      if (result.success) toast.success(resendMessage(result));
      else toast.error(resendMessage(result));
      if (result.deliveryId) {
        setDetail(null);
        await load();
      }
    } catch (err) {
      console.error('Resend webhook delivery failed:', err);
      toast.error(tFailure('failed'));
    } finally {
      setResendingId(null);
    }
  };
  const guardedResend = (id: string) =>
    guard(() => resend(id), { action: tActions('resendWebhook') })();

  const resendBlocked = !canResend ? th('memberNote') : !webhookActive ? th('pausedNote') : null;

  const statusPill = (delivery: WebhookDeliverySummary) => (
    <span
      className={cn(
        'inline-flex h-5 shrink-0 items-center rounded-4xl border px-2 text-xs font-medium tabular-nums',
        deliverySucceeded(delivery)
          ? 'border-green-500/30 bg-green-500/10 text-green-700 dark:text-green-400'
          : 'border-red-500/30 bg-red-500/10 text-red-700 dark:text-red-400',
      )}
    >
      {delivery.statusCode ?? th('noAnswer')}
    </span>
  );
  const statusIcon = (delivery: WebhookDeliverySummary) =>
    deliverySucceeded(delivery) ? (
      <CheckCircle2
        className="h-4 w-4 shrink-0 text-green-600 dark:text-green-400"
        aria-label={th('succeeded')}
      />
    ) : (
      <XCircle
        className="h-4 w-4 shrink-0 text-red-600 dark:text-red-400"
        aria-label={th('failed')}
      />
    );

  if (deliveries === null) {
    return (
      <div className="flex justify-center py-8">
        <LoadingDots size="md" label={th('loading')} className="text-muted-foreground" />
      </div>
    );
  }

  if (detail) {
    const canSend = !resendBlocked && detail.payload != null;
    const request = [
      `POST ${detail.urlHost ?? ''}`,
      'Content-Type: application/json',
      'User-Agent: Ansvisor-Webhook/1.0 (+https://ansvisor.com)',
      `X-Webhook-Secret: ${MASKED_SECRET}`,
      `X-Ansvisor-Delivery: ${detail.deliveryKey}`,
    ].join('\n');
    const answer =
      detail.statusCode != null
        ? `HTTP ${detail.statusCode}${detail.responseExcerpt ? `\n\n${detail.responseExcerpt}` : ''}`
        : th('noResponse', { error: detail.error ?? '' });
    const pre =
      'max-h-36 overflow-auto rounded-md border bg-muted/40 p-2.5 font-mono text-[11px] leading-relaxed break-all whitespace-pre-wrap';

    return (
      <div className="space-y-3" data-slot="webhook-delivery-detail">
        <Button variant="ghost" size="sm" className="-ms-2" onClick={() => setDetail(null)}>
          <ChevronLeft className="rtl:rotate-180" />
          {th('back')}
        </Button>
        <div className="flex items-center gap-2">
          {statusIcon(detail)}
          <span className="flex-1 truncate text-sm font-medium">{eventLabel(detail.event)}</span>
          {statusPill(detail)}
        </div>
        <div className="max-h-[23rem] space-y-3 overflow-y-auto pe-1">
          <dl className="space-y-1.5 rounded-md border p-3 text-xs">
            {[
              [th('time'), when(detail.createdAt)],
              [th('duration'), duration(detail.durationMs)],
              [th('event'), detail.event],
              [th('address'), detail.urlHost ?? ''],
              [th('deliveryId'), detail.deliveryKey],
            ].map(([label, value]) => (
              <div key={label} className="flex justify-between gap-3">
                <dt className="text-muted-foreground">{label}</dt>
                <dd className="truncate text-end tabular-nums">{value}</dd>
              </div>
            ))}
          </dl>
          <div className="space-y-1.5">
            <p className="text-xs font-medium">{th('request')}</p>
            <pre className={pre}>{request}</pre>
            {detail.payload != null ? (
              <pre className={pre}>{prettyPayload(detail.payload)}</pre>
            ) : (
              <p className="text-xs text-muted-foreground">{th('payloadNotKept')}</p>
            )}
          </div>
          <div className="space-y-1.5">
            <p className="text-xs font-medium">{th('response')}</p>
            <pre className={pre}>{answer}</pre>
            {detail.statusCode != null && (
              <p className="text-xs text-muted-foreground">{th('responseKept')}</p>
            )}
          </div>
        </div>
        <div className="flex items-center justify-between gap-3 border-t pt-3">
          <p className="text-xs text-muted-foreground">{resendBlocked ?? th('resendHint')}</p>
          <Button
            size="sm"
            variant={deliverySucceeded(detail) ? 'outline' : 'default'}
            className="gap-2"
            disabled={!canSend || resendingId !== null}
            onClick={() => guardedResend(detail.id)}
          >
            {resendingId === detail.id ? <LoadingDots /> : <RefreshCw />}
            {resendingId === detail.id ? th('resending') : th('resend')}
          </Button>
        </div>
      </div>
    );
  }

  if (deliveries.length === 0) {
    return (
      <div className="space-y-3">
        {loadFailed ? (
          <p className="text-xs text-destructive" role="alert">
            {th('loadError')}
          </p>
        ) : (
          <div className="rounded-md border p-6 text-center">
            <p className="text-sm font-medium">{th('emptyTitle')}</p>
            <p className="mt-1 text-xs text-muted-foreground">{th('emptyBody')}</p>
          </div>
        )}
        <p className="text-xs text-muted-foreground">{th('contentPagesNote')}</p>
      </div>
    );
  }

  const failed = deliveries.filter((delivery) => !deliverySucceeded(delivery)).length;

  return (
    <div className="space-y-3" data-slot="webhook-deliveries">
      {resendBlocked && (
        <p className="rounded-md border bg-muted/40 p-3 text-xs text-muted-foreground">
          {resendBlocked}
        </p>
      )}
      <div className="flex items-center justify-between gap-3 text-xs text-muted-foreground">
        <span>{th('summary', { count: deliveries.length, failed })}</span>
        <span>{th('kept')}</span>
      </div>
      <ul className="max-h-[23rem] divide-y overflow-y-auto rounded-md border">
        {deliveries.map((delivery) => {
          const showResend = !deliverySucceeded(delivery) && !resendBlocked;
          return (
            <li key={delivery.id} className="flex items-center gap-3 px-3 py-2.5 hover:bg-muted/50">
              <button
                type="button"
                className="flex min-w-0 flex-1 cursor-pointer items-center gap-3 text-start"
                onClick={() => void open(delivery.id)}
                disabled={openingId !== null}
                aria-label={th('openDelivery', { event: eventLabel(delivery.event) })}
              >
                {statusIcon(delivery)}
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm">
                    {eventLabel(delivery.event)}
                    {delivery.isRedelivery && (
                      <span className="text-xs text-muted-foreground"> · {th('redelivery')}</span>
                    )}
                  </span>
                  <span className="block truncate text-xs text-muted-foreground tabular-nums">
                    {[when(delivery.createdAt), duration(delivery.durationMs)]
                      .filter(Boolean)
                      .join(' · ')}
                  </span>
                </span>
                {openingId === delivery.id ? <LoadingDots /> : statusPill(delivery)}
              </button>
              {showResend ? (
                <Button
                  variant="outline"
                  size="sm"
                  className="gap-2"
                  disabled={resendingId !== null}
                  onClick={() => guardedResend(delivery.id)}
                >
                  {resendingId === delivery.id ? <LoadingDots /> : <RefreshCw />}
                  {resendingId === delivery.id ? th('resending') : th('resend')}
                </Button>
              ) : (
                <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground rtl:rotate-180" />
              )}
            </li>
          );
        })}
      </ul>
      <p className="text-xs text-muted-foreground">{th('contentPagesNote')}</p>
    </div>
  );
}
