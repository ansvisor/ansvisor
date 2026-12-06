// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';

/** The person's pinned metric cards (00586): their own profile row. */

const ME = 'user-1';
let signedIn = true;
let stored: unknown = null;
let updates: { row: Record<string, unknown>; id: unknown }[] = [];
let failWrite = false;

vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({
    auth: { getUser: async () => ({ data: { user: signedIn ? { id: ME } : null } }) },
    from: (table: string) => {
      expect(table).toBe('profiles');
      let pending: Record<string, unknown> | null = null;
      const chain = {
        select: () => chain,
        update: (row: Record<string, unknown>) => {
          pending = row;
          return chain;
        },
        eq: (_column: string, id: unknown) => {
          if (pending) updates.push({ row: pending, id });
          return chain;
        },
        maybeSingle: async () => ({ data: { kpi_pins: stored }, error: null }),
        then: (resolve: (value: unknown) => unknown) =>
          Promise.resolve({ error: failWrite ? { message: 'no' } : null }).then(resolve),
      };
      return chain;
    },
  }),
}));

const { readKpiPins, saveKpiPins } = await import('./kpi-pins');

beforeEach(() => {
  signedIn = true;
  stored = null;
  updates = [];
  failWrite = false;
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

describe('readKpiPins', () => {
  it('gives the saved cards, known ones only', async () => {
    stored = ['coverage', 'gone', 'mentions'];
    expect(await readKpiPins()).toEqual(['coverage', 'mentions']);
  });

  it('gives null for the defaults when nothing is saved or nobody is signed in', async () => {
    expect(await readKpiPins()).toBeNull();
    signedIn = false;
    stored = ['coverage'];
    expect(await readKpiPins()).toBeNull();
  });
});

describe('saveKpiPins', () => {
  it('keeps the cards on the person’s own row', async () => {
    expect(await saveKpiPins(['coverage', 'visibility'])).toEqual({ ok: true });
    expect(updates).toEqual([{ row: { kpi_pins: ['coverage', 'visibility'] }, id: ME }]);
  });

  it('refuses an unknown card, a repeat, an empty row or more than five', async () => {
    expect(await saveKpiPins(['coverage', 'nope'])).toEqual({ ok: false });
    expect(await saveKpiPins(['coverage', 'coverage'])).toEqual({ ok: false });
    expect(await saveKpiPins([])).toEqual({ ok: false });
    expect(
      await saveKpiPins([
        'visibility',
        'mentions',
        'citations',
        'coverage',
        'netSentiment',
        'avgPosition',
      ]),
    ).toEqual({ ok: false });
    expect(updates).toEqual([]);
  });

  it('answers ok: false when signed out or the write fails, never throws', async () => {
    signedIn = false;
    expect(await saveKpiPins(['coverage'])).toEqual({ ok: false });
    signedIn = true;
    failWrite = true;
    expect(await saveKpiPins(['coverage'])).toEqual({ ok: false });
  });
});
