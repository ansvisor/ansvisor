import { expect, it, vi } from 'vitest';

vi.mock('../config/supabase.js', () => ({ default: {} }));
const { sendAccessOpened } = await import('./access-opened-email.js');

const db = (row) => ({
  from: () => ({
    select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: row, error: null }) }) }),
  }),
});
const ask = async (row, locale = 'en') => {
  const deliver = vi.fn().mockResolvedValue('sent');
  const languages = async ([id]) => new Map([[id, locale]]);
  return [await sendAccessOpened('r1', { db: db(row), deliver, languages }), deliver];
};
const request = { email: 'ana@shop.test', requested_by: 'u1', kind: 'simulation_access' };

it('tells the person who asked, in their language, with the way in', async () => {
  const [status, deliver] = await ask({ ...request, brands: { name: '<b>Shop</b>' } });
  expect(status).toBe('sent');
  const [mail] = deliver.mock.calls[0];
  expect(mail).toMatchObject({
    to: ['ana@shop.test'],
    subject: 'Customer Simulation is open on your account',
  });
  expect(mail.html).toContain('/dashboard/simulation');
  expect(mail.html).toContain('&lt;b&gt;Shop&lt;/b&gt;');
  // The brand may be gone by now.
  const [, turkish] = await ask({ ...request, brands: null }, 'tr');
  expect(turkish.mock.calls[0][0].subject).toBe('Müşteri Simülasyonu hesabınızda açıldı');
});

it('sends nothing for another kind of request, or none', async () => {
  for (const row of [null, { ...request, kind: 'simulation_questions' }]) {
    const [status, deliver] = await ask(row);
    expect(status).toBe('not_found');
    expect(deliver).not.toHaveBeenCalled();
  }
});
