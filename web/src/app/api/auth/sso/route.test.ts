// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

/**
 * POST /api/auth/sso: does a domain sign in with a company account (00639)?
 * Only yes or no, from the domain alone; anything else is no.
 */

const state = vi.hoisted(() => ({
  domains: new Set<string>(),
  asked: [] as unknown[],
  fail: false,
}));
vi.mock('@/lib/supabase/admin', () => ({
  supabaseAdmin: {
    from: () => ({
      select: () => ({
        eq: (_column: string, value: string) => ({
          maybeSingle: async () => {
            state.asked.push(value);
            if (state.fail) return { data: null, error: { message: 'down' } };
            return { data: state.domains.has(value) ? { domain: value } : null, error: null };
          },
        }),
      }),
    }),
  },
}));

const { POST } = await import('./route');

const ask = (body: unknown) =>
  POST(
    new NextRequest('https://app.example.com/api/auth/sso', {
      method: 'POST',
      body: typeof body === 'string' ? body : JSON.stringify(body),
    }),
  ).then((res) => res.json());

beforeEach(() => {
  state.domains = new Set(['sirket.com']);
  state.asked = [];
  state.fail = false;
});

describe('POST /api/auth/sso', () => {
  it('says yes only for a domain with company sign-in', async () => {
    expect(await ask({ domain: ' Sirket.COM ' })).toEqual({ sso: true });
    expect(await ask({ domain: 'baska.com' })).toEqual({ sso: false });
    expect(state.asked).toEqual(['sirket.com', 'baska.com']);
  });

  it('says no to anything that isn’t a domain, without looking', async () => {
    for (const body of [{}, { domain: 'not a domain' }, { domain: 42 }, 'not json']) {
      expect(await ask(body)).toEqual({ sso: false });
    }
    expect(state.asked).toEqual([]);
  });

  it('says no when the lookup fails', async () => {
    state.fail = true;
    vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(await ask({ domain: 'sirket.com' })).toEqual({ sso: false });
  });
});
