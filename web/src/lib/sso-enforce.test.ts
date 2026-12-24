// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';

/** "Only company sign-in" (00639): who must sign in through their company. */

const ORG = '11111111-1111-4111-8111-111111111111';

const state = vi.hoisted(() => ({
  connections: [] as Record<string, unknown>[],
  domains: [] as Record<string, unknown>[],
  fail: false,
}));

vi.mock('@/lib/supabase/admin', () => ({
  supabaseAdmin: {
    from: (table: string) => {
      const filters: [string, unknown][] = [];
      const builder = {
        select: () => builder,
        eq: (c: string, v: unknown) => {
          filters.push([c, v]);
          return builder;
        },
        maybeSingle: async () => {
          if (state.fail) return { data: null, error: { message: 'down' } };
          const rows = table === 'sso_connections' ? state.connections : state.domains;
          return {
            data: rows.find((r) => filters.every(([c, v]) => r[c] === v)) ?? null,
            error: null,
          };
        },
      };
      return builder;
    },
  },
}));

const { mustUseSso } = await import('./sso-enforce');

const person = (email: string, provider = 'email') => ({ email, app_metadata: { provider } });

beforeEach(() => {
  state.fail = false;
  state.connections = [{ id: 'c1', organization_id: ORG, enforce: true }];
  state.domains = [{ connection_id: 'c1', domain: 'sirket.com' }];
});

describe('mustUseSso', () => {
  it('holds someone on an SSO domain who came in another way', async () => {
    expect(await mustUseSso(person('Ayse@Sirket.com'), ORG, 'analyst')).toBe(true);
    expect(await mustUseSso(person('ayse@sirket.com', 'google'), ORG, 'manager')).toBe(true);
  });

  it('lets through SSO sessions, Admins and other domains', async () => {
    expect(
      await mustUseSso(
        person('ayse@sirket.com', 'sso:44444444-4444-4444-8444-444444444444'),
        ORG,
        'analyst',
      ),
    ).toBe(false);
    expect(await mustUseSso(person('ayse@sirket.com'), ORG, 'admin')).toBe(false);
    expect(await mustUseSso(person('cal@ajans.com'), ORG, 'analyst')).toBe(false);
  });

  it('holds no one when the rule is off, or the read fails', async () => {
    state.connections[0].enforce = false;
    expect(await mustUseSso(person('ayse@sirket.com'), ORG, 'analyst')).toBe(false);
    state.connections[0].enforce = true;
    state.fail = true;
    vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(await mustUseSso(person('ayse@sirket.com'), ORG, 'analyst')).toBe(false);
  });
});
