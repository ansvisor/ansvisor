import { describe, expect, it, vi } from 'vitest';

vi.mock('../config/supabase.js', () => ({ default: {} }));
const { memoryDb } = await import('./simulation/memory-db.test-util.js');
const { ACCESS_AGAIN_DAYS, DAILY_LIMIT, renderRequest, requestAccess, requestPurchase } =
  await import('./purchase-requests.js');

const BRAND = { id: 'b1', name: 'Our Shop' };
const USER = { id: 'u1', email: 'ana@shop.test' };
const WANTS = { kind: 'simulation_questions', amount: 1500, period: 'month' };
const NOW = Date.parse('2026-12-31T12:00:00Z');
const tables = (requests = [], settings = []) => ({
  organizations: [{ id: 'o1', name: 'Shop Group' }],
  purchase_requests: requests,
  purchase_request_settings: settings,
  profiles: [{ id: 'u1', full_name: 'Ana Silva', role: 'manager' }],
});
const ask = async (all, deliver = vi.fn().mockResolvedValue('sent'), user = USER) => {
  const db = memoryDb(all);
  const asked = await requestPurchase(
    { brand: BRAND, orgId: 'o1', user, wants: WANTS },
    { db, deliver, now: NOW },
  );
  await asked.sending;
  return { asked, deliver, rows: db.tables?.purchase_requests ?? all.purchase_requests };
};

describe('requestPurchase', () => {
  it('keeps the request and tells the team who asks, for what', async () => {
    const { asked, deliver, rows } = await ask(tables());
    expect(asked.email).toBe('ana@shop.test');
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      organization_id: 'o1',
      brand_id: 'b1',
      requested_by: 'u1',
      email: 'ana@shop.test',
      ...WANTS,
      emailed_at: expect.any(String),
    });
    const mail = deliver.mock.calls[0][0];
    expect(mail).toMatchObject({ to: ['support@ansvisor.com'], replyTo: 'ana@shop.test' });
    expect(mail.subject).toBe('Shop Group wants 1,500 simulation questions a month');
    for (const text of ['Shop Group', 'Our Shop', 'ana@shop.test'])
      expect(mail.html).toContain(text);
  });

  it("e-mails the staff's own list, in its language", async () => {
    const recipients = ['a@ansvisor.com', 'b@empler.ai'];
    const { deliver } = await ask(tables([], [{ id: true, recipients, locale: 'tr' }]));
    const mail = deliver.mock.calls[0][0];
    expect(mail.to).toEqual(recipients);
    expect(mail.subject).toBe('Shop Group: ayda 1.500 simülasyon sorusu istiyor');
  });

  it.each([
    ['is refused', vi.fn().mockResolvedValue('refused')],
    ['breaks', vi.fn().mockRejectedValue(new Error('down'))],
  ])('keeps the request when the e-mail %s', async (_, deliver) => {
    const { rows } = await ask(tables(), deliver);
    expect(rows).toHaveLength(1);
    expect(rows[0].emailed_at ?? null).toBeNull();
  });

  it('takes only so many from a workspace in a day', async () => {
    const at = (hours) => new Date(NOW - hours * 3_600_000).toISOString();
    const some = (hours) =>
      Array.from({ length: DAILY_LIMIT }, () => ({ organization_id: 'o1', created_at: at(hours) }));
    await expect(ask(tables(some(1)))).rejects.toMatchObject({ code: 'too_many', status: 429 });
    await expect(ask(tables(some(25)))).resolves.toBeDefined();
  });

  it('needs an address to reply to', async () => {
    await expect(ask(tables(), undefined, { id: 'u1' })).rejects.toMatchObject({ status: 400 });
  });
});

describe('requestAccess', () => {
  const ask = async (requests, kind = 'simulation_access', locale = 'en') => {
    const all = tables(requests, [{ id: true, recipients: [], locale }]);
    all.organizations = [
      { id: 'o1', name: 'Shop Group', plan: 'growth', subscription_status: 'trialing' },
    ];
    const deliver = vi.fn().mockResolvedValue('sent');
    const db = memoryDb(all);
    const asked = await requestAccess(
      { brand: BRAND, orgId: 'o1', user: USER, kind },
      { db, deliver, now: NOW },
    );
    await asked.sending;
    return { asked, deliver, rows: db.tables?.purchase_requests ?? all.purchase_requests };
  };

  it('keeps it without an amount and tells the team who, where and on which plan', async () => {
    const { asked, deliver, rows } = await ask([]);
    expect(asked).toMatchObject({ email: 'ana@shop.test', kept: true });
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ kind: 'simulation_access', requested_by: 'u1' });
    expect(rows[0]).not.toHaveProperty('amount');
    const [mail] = deliver.mock.calls[0];
    expect(mail.replyTo).toBe('ana@shop.test');
    expect(mail.subject).toBe('Shop Group wants to try Customer Simulation');
    for (const text of ['Ana Silva (Manager)', 'ana@shop.test', 'Our Shop', 'Growth, free trial'])
      expect(mail.html).toContain(text);
  });

  it('says it in the language of the list', async () => {
    const { deliver } = await ask([], 'ads_access', 'tr');
    expect(deliver.mock.calls[0][0].subject).toBe("Shop Group Reklamlar'ı denemek istiyor");
  });

  it('keeps and sends nothing while the last one waits, or soon after it was dealt with', async () => {
    const before = (days, kind = 'simulation_access') => ({
      id: 'r1',
      organization_id: 'o1',
      kind,
      done_at: days === null ? null : new Date(NOW - days * 86_400_000).toISOString(),
    });
    for (const row of [before(null), before(1)]) {
      const { asked, deliver, rows } = await ask([row]);
      expect(asked.kept).toBe(false);
      expect(deliver).not.toHaveBeenCalled();
      expect(rows).toHaveLength(1);
    }
    for (const row of [before(ACCESS_AGAIN_DAYS + 1), before(null, 'ads_access')])
      expect((await ask([row])).asked.kept).toBe(true);
  });
});

it('writes what people typed as plain text', () => {
  const mail = renderRequest(
    { account: 'A\nB', brand: '<b>x</b>', email: 'a@b.c', ...WANTS, note: '<script>' },
    'en',
  );
  expect(mail.subject).toBe('A B wants 1,500 simulation questions a month');
  expect(mail.html).toContain('&lt;b&gt;x&lt;/b&gt;');
  expect(mail.html).not.toContain('<script>');
});
