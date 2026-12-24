import { describe, expect, it, vi } from 'vitest';

vi.mock('../../config/supabase.js', () => ({ default: {} }));

const { STATE_TTL_MS, consumeState, createState, hashToken } = await import('./oauth-state.js');

/**
 * The OAuth state of an install started in Ansvisor (#1266, 00697): kept as
 * its hash only, bound to the shop, used once, within 10 minutes.
 */

const NOW = new Date('2026-12-24T12:00:00Z');
const SHOP = 'acme-outdoor.myshopify.com';
const WHO = { userId: 'u1', organizationId: 'o1', brandId: 'b1', shop: SHOP };

/** shopify_oauth_states in memory, with the calls the module makes. */
function statesDb() {
  const rows = [];
  return {
    rows,
    from: () => ({
      insert: async (row) => {
        rows.push(row);
        return { error: null };
      },
      delete: () => ({
        lt: async (column, value) => {
          for (let i = rows.length - 1; i >= 0; i--) if (rows[i][column] < value) rows.splice(i, 1);
          return { error: null };
        },
        eq: (column, value) => ({
          select: async () => {
            const hit = rows.filter((r) => r[column] === value);
            for (const r of hit) rows.splice(rows.indexOf(r), 1);
            return { data: hit, error: null };
          },
        }),
      }),
    }),
  };
}

describe('the OAuth state', () => {
  it('keeps only its hash, with who it is for', async () => {
    const db = statesDb();
    const state = await createState(WHO, { db, now: NOW });
    expect(db.rows).toEqual([
      {
        state_hash: hashToken(state),
        user_id: 'u1',
        organization_id: 'o1',
        brand_id: 'b1',
        shop: SHOP,
        expires_at: new Date(NOW.getTime() + STATE_TTL_MS).toISOString(),
      },
    ]);
    expect(JSON.stringify(db.rows)).not.toContain(state);
  });

  it('works once, for its shop', async () => {
    const db = statesDb();
    const state = await createState(WHO, { db, now: NOW });
    expect(await consumeState(state, SHOP, { db, now: NOW })).toEqual({
      user_id: 'u1',
      organization_id: 'o1',
      brand_id: 'b1',
      shop: SHOP,
    });
    expect(await consumeState(state, SHOP, { db, now: NOW })).toBeNull();
  });

  it('is used up by a callback for another shop, which connects nothing', async () => {
    const db = statesDb();
    const state = await createState(WHO, { db, now: NOW });
    expect(await consumeState(state, 'other.myshopify.com', { db, now: NOW })).toBeNull();
    expect(await consumeState(state, SHOP, { db, now: NOW })).toBeNull();
  });

  it('expires after 10 minutes, and old ones are cleared as new ones come', async () => {
    const db = statesDb();
    const state = await createState(WHO, { db, now: NOW });
    const later = new Date(NOW.getTime() + STATE_TTL_MS + 1);
    expect(await consumeState(state, SHOP, { db, now: later })).toBeNull();
    await createState(WHO, { db, now: NOW });
    await createState(WHO, { db, now: new Date(NOW.getTime() + 2 * STATE_TTL_MS) });
    expect(db.rows).toHaveLength(1);
  });

  it('refuses a state that can’t be one', async () => {
    expect(await consumeState(undefined, SHOP, { db: statesDb() })).toBeNull();
    expect(await consumeState('short', SHOP, { db: statesDb() })).toBeNull();
  });
});
