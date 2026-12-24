// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { addTopicWith, renameTopicWith, type Client } from './store';

/**
 * Adding and renaming a topic with the client given: the natural key (case
 * and spacing aside) refuses a second topic of the same name.
 */

type Row = { id: string; brand_id: string; name: string; is_active: boolean };

/** A client over one topics table, enough for the store's reads and writes. */
function fakeClient(rows: Row[]) {
  const from = () => {
    const filters: [string, unknown][] = [];
    let write: { kind: 'insert' | 'update'; values: Partial<Row> } | null = null;
    const matching = () =>
      rows.filter((row) => filters.every(([k, v]) => row[k as keyof Row] === v));
    const builder = {
      select: () => builder,
      eq: (k: string, v: unknown) => (filters.push([k, v]), builder),
      insert: (values: Partial<Row>) => ((write = { kind: 'insert', values }), builder),
      update: (values: Partial<Row>) => ((write = { kind: 'update', values }), builder),
      maybeSingle: async () => ({ data: matching()[0] ?? null, error: null }),
      single: async () => {
        if (write?.kind === 'insert') {
          const row = { id: `t${rows.length + 1}`, is_active: true, ...write.values } as Row;
          rows.push(row);
          return { data: row, error: null };
        }
        const row = matching()[0];
        Object.assign(row, write?.values);
        return { data: row, error: null };
      },
      then: (resolve: (value: { data: Row[]; error: null }) => void) =>
        resolve({ data: matching(), error: null }),
    };
    return builder;
  };
  return { from } as unknown as Client;
}

const rows = (): Row[] => [
  { id: 't1', brand_id: 'b1', name: 'Pricing', is_active: true },
  { id: 't2', brand_id: 'b1', name: 'Integrations', is_active: true },
];

describe('the topic store', () => {
  it('adds a topic, and refuses a name the brand has, case and spacing aside', async () => {
    const table = rows();
    const client = fakeClient(table);
    expect(await addTopicWith(client, 'b1', '  Security  ')).toMatchObject({
      ok: true,
      topic: { name: 'Security', brandId: 'b1' },
    });
    expect(await addTopicWith(client, 'b1', ' pricing ')).toMatchObject({
      ok: false,
      reason: 'duplicate',
    });
    expect(await addTopicWith(client, 'b1', '   ')).toMatchObject({ ok: false, reason: 'invalid' });
    expect(table).toHaveLength(3);
  });

  it("renames a topic, but not to another's name or its own", async () => {
    const client = fakeClient(rows());
    expect(await renameTopicWith(client, 't1', 'Plans')).toMatchObject({
      ok: true,
      topic: { id: 't1', name: 'Plans' },
    });
    expect(await renameTopicWith(client, 't1', 'integrations')).toMatchObject({
      ok: false,
      reason: 'duplicate',
    });
    expect(await renameTopicWith(client, 't1', 'Plans')).toMatchObject({
      ok: false,
      reason: 'invalid',
    });
    expect(await renameTopicWith(client, 'nope', 'X')).toMatchObject({
      ok: false,
      reason: 'not_found',
    });
  });
});
