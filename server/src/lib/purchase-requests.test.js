import { describe, expect, it, vi } from 'vitest';

vi.mock('../config/supabase.js', () => ({ default: {} }));
const { memoryDb } = await import('./simulation/memory-db.test-util.js');
const { DAILY_LIMIT, renderRequest, requestPurchase } = await import('./purchase-requests.js');

const BRAND = { id: 'b1', name: 'Our Shop' };
const USER = { id: 'u1', email: 'ana@shop.test' };
const WANTS = { kind: 'simulation_questions', amount: 1500, period: 'month' };
const NOW = Date.parse('2026-12-31T12:00:00Z');
const tables = (requests = [], settings = []) => ({
  organizations: [{ id: 'o1', name: 'Shop Group' }],
  purchase_requests: requests,
  purchase_request_settings: settings,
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

it('writes what people typed as plain text', () => {
  const mail = renderRequest(
    { account: 'A\nB', brand: '<b>x</b>', email: 'a@b.c', ...WANTS, note: '<script>' },
    'en',
  );
  expect(mail.subject).toBe('A B wants 1,500 simulation questions a month');
  expect(mail.html).toContain('&lt;b&gt;x&lt;/b&gt;');
  expect(mail.html).not.toContain('<script>');
});
