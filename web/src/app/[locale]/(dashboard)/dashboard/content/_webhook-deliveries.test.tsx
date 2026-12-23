import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '../../../../../../messages/en.json';
import type {
  WebhookDeliveryDetail,
  WebhookDeliverySummary,
} from '@/lib/content/webhook-deliveries';

const getWebhookDeliveries = vi.hoisted(() => vi.fn());
const getWebhookDelivery = vi.hoisted(() => vi.fn());
const resendWebhookDelivery = vi.hoisted(() => vi.fn());
const toast = vi.hoisted(() => ({ error: vi.fn(), success: vi.fn() }));
vi.mock('@/lib/actions/content', () => ({
  getWebhookDeliveries,
  getWebhookDelivery,
  resendWebhookDelivery,
}));
vi.mock('sonner', () => ({ toast }));

const { WebhookDeliveries } = await import('./_webhook-deliveries');

/**
 * Webhook Settings › Delivery history (#3468): the brand's last sends, one's
 * request and answer, and Resend for those who can edit the webhook.
 */

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

let container: HTMLDivElement;
let root: Root;

const FAILED: WebhookDeliverySummary = {
  id: 'd-failed',
  event: 'action_task.sent',
  statusCode: 500,
  error: null,
  durationMs: 1240,
  createdAt: '2026-12-23T21:46:31Z',
  isRedelivery: false,
};
const DELIVERED: WebhookDeliverySummary = {
  id: 'd-ok',
  event: 'daily_pulse.created',
  statusCode: 200,
  error: null,
  durationMs: 312,
  createdAt: '2026-12-23T03:12:08Z',
  isRedelivery: true,
};
const TIMED_OUT: WebhookDeliverySummary = {
  ...FAILED,
  id: 'd-timeout',
  event: 'tracking_run.completed',
  statusCode: null,
  error: 'Request timed out',
};

async function render({ canResend = true, webhookActive = true } = {}) {
  await act(async () => {
    root.render(
      <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
        <WebhookDeliveries brandId="brand-1" canResend={canResend} webhookActive={webhookActive} />
      </NextIntlClientProvider>,
    );
  });
  await act(async () => {});
}
const text = () => container.textContent ?? '';
const buttons = (name: string) =>
  [...container.querySelectorAll<HTMLButtonElement>('button')].filter((b) =>
    b.textContent?.includes(name),
  );

beforeEach(() => {
  getWebhookDeliveries.mockReset().mockResolvedValue([FAILED, DELIVERED, TIMED_OUT]);
  getWebhookDelivery.mockReset();
  resendWebhookDelivery.mockReset();
  toast.error.mockReset();
  toast.success.mockReset();
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

describe('WebhookDeliveries', () => {
  it('lists the brand’s sends with their event, status and duration, and counts the failed ones', async () => {
    await render();
    expect(getWebhookDeliveries).toHaveBeenCalledWith('brand-1');
    expect(text()).toContain('Last 3 deliveries · 2 failed');
    expect(text()).toContain('Action Center task sent');
    expect(text()).toContain('500');
    expect(text()).toContain('1,240 ms');
    expect(text()).toContain('No answer');
    expect(text()).toContain('resend');
    // Resend sits on the failed rows only.
    expect(buttons('Resend')).toHaveLength(2);
  });

  it('resends a failed delivery, says how it was answered, and reloads the list', async () => {
    resendWebhookDelivery.mockResolvedValue({ success: true, status: 200, deliveryId: 'new' });
    await render();
    await act(async () => buttons('Resend')[0].click());
    expect(resendWebhookDelivery).toHaveBeenCalledWith('brand-1', 'd-failed');
    expect(toast.success).toHaveBeenCalledWith('Resent: HTTP 200');
    expect(getWebhookDeliveries).toHaveBeenCalledTimes(2);
  });

  it('says why a resend was refused', async () => {
    resendWebhookDelivery.mockResolvedValue({
      success: false,
      status: 0,
      failure: 'webhook_inactive',
    });
    await render();
    await act(async () => buttons('Resend')[0].click());
    expect(toast.error).toHaveBeenCalledWith('The webhook is paused or removed.');
  });

  it('shows a member the history, without Resend', async () => {
    await render({ canResend: false });
    expect(text()).toContain('Only admins and managers can resend them.');
    expect(buttons('Resend')).toHaveLength(0);
  });

  it('offers no Resend while the webhook is paused', async () => {
    await render({ webhookActive: false });
    expect(text()).toContain('The webhook is paused.');
    expect(buttons('Resend')).toHaveLength(0);
  });

  it('opens a delivery: its request headers, masked secret, body and answer', async () => {
    const detail: WebhookDeliveryDetail = {
      ...FAILED,
      urlHost: 'hooks.example.com',
      payload: '{"event":"action_task.sent","task":{"id":"t1"}}',
      responseExcerpt: '{"error":"Zap step 2 failed"}',
      deliveryKey: 'd-failed',
    };
    getWebhookDelivery.mockResolvedValue(detail);
    await render();
    const row = container.querySelector<HTMLButtonElement>(
      'button[aria-label="Open the Action Center task sent delivery"]',
    )!;
    await act(async () => row.click());
    expect(getWebhookDelivery).toHaveBeenCalledWith('brand-1', 'd-failed');
    expect(text()).toContain('POST hooks.example.com');
    expect(text()).toContain('X-Webhook-Secret: ••••••••');
    expect(text()).toContain('X-Ansvisor-Delivery: d-failed');
    expect(text()).toContain('"id": "t1"');
    expect(text()).toContain('Zap step 2 failed');
    expect(text()).toContain('Sends the same data with the same headers to the saved address.');
  });

  it('cannot resend a delivery whose body was too large to keep', async () => {
    getWebhookDelivery.mockResolvedValue({
      ...TIMED_OUT,
      urlHost: 'hooks.example.com',
      payload: null,
      responseExcerpt: null,
      deliveryKey: 'd-timeout',
    });
    await render();
    const row = container.querySelector<HTMLButtonElement>(
      'button[aria-label="Open the Tracking data ready delivery"]',
    )!;
    await act(async () => row.click());
    expect(text()).toContain("too large to keep, so it can't be shown or resent");
    expect(text()).toContain('No answer arrived: Request timed out');
    expect(buttons('Resend')[0].disabled).toBe(true);
  });

  it('shows an empty history with where content page sends are', async () => {
    getWebhookDeliveries.mockResolvedValue([]);
    await render();
    expect(text()).toContain('No deliveries yet');
    expect(text()).toContain('Content page sends are listed in the Library.');
  });
});
