// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const insert = vi.fn();
const invoicesList = vi.fn();
const getUserById = vi.fn();
const orgRow = { id: 'org-1', plan: 'starter' };

vi.mock('@/lib/stripe', () => ({
  stripe: { invoices: { list: (...a: unknown[]) => invoicesList(...a) } },
}));
vi.mock('@/lib/supabase/admin', () => {
  const chain = (result: unknown) => {
    const q: Record<string, unknown> = {};
    for (const m of ['select', 'eq', 'order', 'limit']) q[m] = () => q;
    q.maybeSingle = async () => result;
    return q;
  };
  return {
    supabaseAdmin: {
      from: (table: string) => {
        if (table === 'organizations') return chain({ data: orgRow, error: null });
        if (table === 'profiles') return chain({ data: { id: 'user-1' }, error: null });
        if (table === 'ga4_purchases') return { insert: (...a: unknown[]) => insert(...a) };
        throw new Error(table);
      },
      auth: { admin: { getUserById: (...a: unknown[]) => getUserById(...a) } },
    },
  };
});

import { purchaseBody, sendGa4Purchase } from './purchase';

const invoice = {
  id: 'in_1',
  customer: 'cus_1',
  amount_paid: 2450,
  currency: 'usd',
  created: 1000,
};
const fetchMock = vi.fn();

beforeEach(() => {
  vi.stubEnv('NEXT_PUBLIC_IS_CLOUD', 'true');
  vi.stubEnv('NEXT_PUBLIC_GA4_MEASUREMENT_ID', 'G-8W0NRSLW79');
  vi.stubEnv('GA4_API_SECRET', 'sekret');
  vi.stubGlobal('fetch', fetchMock);
  fetchMock.mockResolvedValue(new Response(null, { status: 204 }));
  insert.mockResolvedValue({ error: null });
  invoicesList.mockResolvedValue({ data: [] });
  getUserById.mockResolvedValue({ data: { user: { app_metadata: { ga_client_id: '111.222' } } } });
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe('purchaseBody', () => {
  it("is the invoice's purchase for the person", () => {
    expect(purchaseBody({ clientId: '1.2', userId: 'u', invoice, plan: 'growth' })).toEqual({
      client_id: '1.2',
      user_id: 'u',
      events: [
        {
          name: 'purchase',
          params: {
            transaction_id: 'in_1',
            value: 24.5,
            currency: 'USD',
            items: [{ item_name: 'growth' }],
          },
        },
      ],
    });
  });
});

describe('sendGa4Purchase', () => {
  it("claims the workspace's first paid invoice, then sends it once", async () => {
    await sendGa4Purchase(invoice);
    expect(insert).toHaveBeenCalledWith({ organization_id: 'org-1', invoice_id: 'in_1' });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toContain('measurement_id=G-8W0NRSLW79');
    expect(url).toContain('api_secret=sekret');
    expect(JSON.parse(init.body).client_id).toBe('111.222');
  });

  it('sends nothing when the invoice was claimed already (a webhook sent again)', async () => {
    insert.mockResolvedValue({ error: { code: '23505' } });
    await sendGa4Purchase(invoice);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('sends nothing for a renewal of a workspace that paid before', async () => {
    invoicesList.mockResolvedValue({ data: [{ id: 'in_0', amount_paid: 4900 }] });
    await sendGa4Purchase(invoice);
    expect(insert).not.toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('falls back to <user id>.0 without a kept client id', async () => {
    getUserById.mockResolvedValue({ data: { user: { app_metadata: {} } } });
    await sendGa4Purchase(invoice);
    expect(JSON.parse(fetchMock.mock.calls[0][1].body).client_id).toBe('user-1.0');
  });

  it('sends nothing without the secret, off the cloud, or for a $0 invoice', async () => {
    vi.stubEnv('GA4_API_SECRET', '');
    await sendGa4Purchase(invoice);
    vi.stubEnv('GA4_API_SECRET', 'sekret');
    vi.stubEnv('NEXT_PUBLIC_IS_CLOUD', 'false');
    await sendGa4Purchase(invoice);
    vi.stubEnv('NEXT_PUBLIC_IS_CLOUD', 'true');
    await sendGa4Purchase({ ...invoice, amount_paid: 0 });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('never throws, and never logs the secret', async () => {
    fetchMock.mockRejectedValue(new Error('failed for ...api_secret=sekret'));
    await expect(sendGa4Purchase(invoice)).resolves.toBeUndefined();
    const logged = JSON.stringify(vi.mocked(console.warn).mock.calls);
    expect(logged).not.toContain('sekret');
  });
});
