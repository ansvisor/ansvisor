import { describe, expect, it } from 'vitest';
import { brandsOfPayingOrgs } from './paying-org-brands.js';

/** A stand-in for PostgREST: capped, filtered, ordered, with `in` and `gt`. */
function fakeDb(tables, { cap = 1000 } = {}) {
  const calls = [];
  return {
    calls,
    from(table) {
      const q = { table, in: [], gt: null, limit: cap };
      const builder = {
        select: () => builder,
        in: (col, vals) => (q.in.push([col, vals]), builder),
        order: () => builder,
        limit: (n) => ((q.limit = Math.min(n, cap)), builder),
        gt: (col, val) => ((q.gt = [col, val]), builder),
        then(resolve) {
          calls.push({ table, inSizes: q.in.map(([, v]) => v.length) });
          let out = [...tables[table]].sort((a, b) => (a.id < b.id ? -1 : 1));
          out = out.filter((r) => q.in.every(([c, v]) => v.includes(r[c])));
          if (q.gt) out = out.filter((r) => r[q.gt[0]] > q.gt[1]);
          resolve({ data: out.slice(0, q.limit), error: null });
        },
      };
      return builder;
    },
  };
}

const pad = (p, i) => `${p}${String(i).padStart(5, '0')}`;

describe('brandsOfPayingOrgs', () => {
  it('reads past the row cap for organizations and for brands', async () => {
    const organizations = Array.from({ length: 1500 }, (_, i) => ({
      id: pad('o', i),
      subscription_status: 'active',
    }));
    const brands = Array.from({ length: 1500 }, (_, i) => ({
      id: pad('b', i),
      organization_id: pad('o', i),
    }));
    const got = await brandsOfPayingOrgs(fakeDb({ organizations, brands }), 'id, organization_id');
    expect(got).toHaveLength(1500);
    expect(new Set(got.map((b) => b.id)).size).toBe(1500);
  });

  it('keeps one organization with over a page of brands whole', async () => {
    const organizations = [{ id: 'o1', subscription_status: 'trialing' }];
    const brands = Array.from({ length: 2300 }, (_, i) => ({
      id: pad('b', i),
      organization_id: 'o1',
    }));
    const got = await brandsOfPayingOrgs(fakeDb({ organizations, brands }), 'id');
    expect(got).toHaveLength(2300);
  });

  it('asks for the brands a hundred organizations at a time', async () => {
    const organizations = Array.from({ length: 250 }, (_, i) => ({
      id: pad('o', i),
      subscription_status: 'active',
    }));
    const db = fakeDb({ organizations, brands: [] });
    await brandsOfPayingOrgs(db, 'id');
    const sizes = db.calls.filter((c) => c.table === 'brands').map((c) => c.inSizes[0]);
    expect(sizes).toEqual([100, 100, 50]);
  });

  it('throws when a read fails', async () => {
    const db = {
      from: () => {
        const b = {
          select: () => b,
          in: () => b,
          order: () => b,
          limit: () => b,
          gt: () => b,
          then: (r) => r({ data: null, error: { message: 'down' } }),
        };
        return b;
      },
    };
    await expect(brandsOfPayingOrgs(db, 'id')).rejects.toThrow('down');
  });
});
