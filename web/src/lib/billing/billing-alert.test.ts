import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { sendBillingAlert } from './billing-alert';

/** The billing alert e-mail: optional, sent through Resend only when fully set up. */

const fetchMock = vi.fn();

beforeEach(() => {
  fetchMock.mockReset().mockResolvedValue({ ok: true, status: 200 });
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe('sendBillingAlert', () => {
  it('sends nothing without BILLING_ALERT_EMAIL', async () => {
    vi.stubEnv('RESEND_API_KEY', 're_test');
    vi.stubEnv('RESEND_FROM_EMAIL', 'billing@example.com');
    vi.stubEnv('BILLING_ALERT_EMAIL', '');
    expect(await sendBillingAlert('s', 't')).toEqual({ result: 'refused', reason: 'no_email' });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('e-mails the alert address through Resend', async () => {
    vi.stubEnv('RESEND_API_KEY', 're_test');
    vi.stubEnv('RESEND_FROM_EMAIL', 'billing@example.com');
    vi.stubEnv('BILLING_ALERT_EMAIL', 'team@example.com');
    expect(await sendBillingAlert('Subject', 'Body')).toMatchObject({ result: 'accepted' });
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('https://api.resend.com/emails');
    expect(JSON.parse(init.body)).toEqual({
      from: 'billing@example.com',
      to: ['team@example.com'],
      subject: 'Subject',
      text: 'Body',
    });
  });

  it('never throws when Resend cannot be reached', async () => {
    vi.stubEnv('RESEND_API_KEY', 're_test');
    vi.stubEnv('RESEND_FROM_EMAIL', 'billing@example.com');
    vi.stubEnv('BILLING_ALERT_EMAIL', 'team@example.com');
    fetchMock.mockRejectedValue(Object.assign(new Error('x'), { name: 'TypeError' }));
    expect(await sendBillingAlert('s', 't')).toEqual({
      result: 'unknown',
      reason: 'unknown:TypeError',
    });
  });
});
