import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/** Ads early access: logged once per person, e-mailed to the team the first time only. */

const rows = { asked: [], org: null, profile: null };
const logAdsActivity = vi.fn();
const deliverEmail = vi.fn();

function table(name) {
  const q = {
    select: () => q,
    eq: () => q,
    limit: async () => ({ data: rows.asked, error: null }),
    maybeSingle: async () => ({ data: name === 'organizations' ? rows.org : rows.profile }),
  };
  return q;
}

vi.mock('../../config/supabase.js', () => ({ default: { from: (name) => table(name) } }));
vi.mock('./activity.js', () => ({ logAdsActivity: (...a) => logAdsActivity(...a) }));
vi.mock('../email.js', () => ({ deliverEmail: (...a) => deliverEmail(...a) }));

const { requestEarlyAccess, buildEarlyAccessEmail, EARLY_ACCESS_EVENT } =
  await import('./early-access.js');

const brand = { id: 'b1', name: 'Northwind' };
const user = { id: 'u1', email: 'person@example.com' };

beforeEach(() => {
  rows.asked = [];
  rows.org = { name: 'Northwind Inc', plan: 'growth', subscription_status: 'active' };
  rows.profile = { full_name: 'Sam Lee', role: 'admin' };
  logAdsActivity.mockReset().mockResolvedValue({ id: 'l1' });
  deliverEmail.mockReset().mockResolvedValue('sent');
  vi.stubEnv('CANCEL_FEEDBACK_EMAILS', 'team@example.com');
});
afterEach(() => vi.unstubAllEnvs());

describe('requestEarlyAccess', () => {
  it('logs the request without the person details and e-mails the team, replies to the person', async () => {
    expect(await requestEarlyAccess({ orgId: 'o1', brand, user })).toEqual({ logged: true });
    expect(logAdsActivity).toHaveBeenCalledWith({
      orgId: 'o1',
      brandId: 'b1',
      actor: { userId: 'u1' },
      event: EARLY_ACCESS_EVENT,
      target: { platform: 'chatgpt' },
    });
    const mail = deliverEmail.mock.calls[0][0];
    expect(mail.to).toEqual(['team@example.com']);
    expect(mail.replyTo).toBe('person@example.com');
    expect(mail.subject).toBe('Northwind Inc asks for Ads early access');
    expect(mail.html).toContain('Sam Lee &lt;person@example.com&gt; (admin)');
    expect(mail.html).toContain('growth · active');
  });

  it('does nothing when the person asked before', async () => {
    rows.asked = [{ id: 'l0' }];
    expect(await requestEarlyAccess({ orgId: 'o1', brand, user })).toEqual({ logged: false });
    expect(logAdsActivity).not.toHaveBeenCalled();
    expect(deliverEmail).not.toHaveBeenCalled();
  });

  it('only logs when the team has no addresses set', async () => {
    vi.stubEnv('CANCEL_FEEDBACK_EMAILS', '');
    expect(await requestEarlyAccess({ orgId: 'o1', brand, user })).toEqual({ logged: true });
    expect(logAdsActivity).toHaveBeenCalledOnce();
    expect(deliverEmail).not.toHaveBeenCalled();
  });
});

describe('buildEarlyAccessEmail', () => {
  it('escapes what the workspace typed', () => {
    const { subject, html } = buildEarlyAccessEmail({
      org: { name: '<b>Acme</b>' },
      brand: { name: 'A & B' },
      user: { email: 'x@example.com' },
    });
    expect(subject).toBe('<b>Acme</b> asks for Ads early access');
    expect(html).toContain('&lt;b&gt;Acme&lt;/b&gt;');
    expect(html).toContain('A &amp; B');
  });
});
