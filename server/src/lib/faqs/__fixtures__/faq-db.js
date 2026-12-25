import { randomUUID } from 'node:crypto';

/**
 * An in-memory stand-in for the tables Content › FAQs reads and writes, with
 * the PostgREST calls lib/faqs makes, the parent row embedded as the queries
 * ask, and claim_faq_sets (00709). Tests only.
 */

const PARENTS = {
  faq_items: { faq_sets: 'set_id' },
  faq_sets: { faq_pages: 'page_id' },
};
const UNIQUE = {
  faq_pages: (r) => `${r.brand_id}|${r.url_key}`,
};
const WORKING = ['queued', 'measuring', 'review', 'approved', 'ready', 'sending', 'sent'];
const DEFAULTS = {
  faq_sets: () => ({ status: 'queued', attempts: 0, claimed_at: null, external: null }),
  faq_items: () => ({ pinned: false, answer: null, answer_state: 'none', edited: false }),
};

export function faqDb(seed = {}) {
  const tables = JSON.parse(JSON.stringify(seed));
  const rows = (name) => (tables[name] ??= []);
  let clock = 0;
  const writes = [];

  const embedded = (table, row) => {
    const out = { ...row };
    for (const [parent, column] of Object.entries(PARENTS[table] ?? {})) {
      out[parent] = rows(parent).find((p) => p.id === row[column]) ?? null;
    }
    return out;
  };
  const at = (row, column) => column.split('.').reduce((value, key) => value?.[key], row);

  function from(table) {
    let op = 'select';
    let payload = null;
    let conflict = false;
    let one = false;
    let head = false;
    let range = null;
    const filters = [];
    const orders = [];
    const add = (test) => {
      filters.push(test);
      return builder;
    };
    const hit = (row) => {
      const full = embedded(table, row);
      return filters.every((test) => test(full));
    };
    const insert = (values) => {
      if (
        table === 'faq_sets' &&
        rows(table).some((r) => r.page_id === values.page_id && WORKING.includes(r.status)) &&
        WORKING.includes(values.status ?? 'queued')
      ) {
        return { error: { code: '23505', message: 'duplicate key' } };
      }
      clock += 1;
      const row = {
        id: randomUUID(),
        created_at: new Date(1_700_000_000_000 + clock).toISOString(),
        ...DEFAULTS[table]?.(),
        ...values,
      };
      rows(table).push(row);
      return { row };
    };
    const run = () => {
      if (op === 'select') {
        let found = rows(table)
          .filter(hit)
          .map((r) => embedded(table, r));
        found.sort((a, b) => {
          for (const [column, up] of orders) {
            if (a[column] === b[column]) continue;
            return a[column] < b[column] === up ? -1 : 1;
          }
          return 0;
        });
        const count = found.length;
        if (head) return { data: null, count, error: null };
        if (range) found = found.slice(range[0], range[1] + 1);
        return { data: one ? (found[0] ?? null) : found, count, error: null };
      }
      writes.push({ table, op });
      if (op === 'insert' || op === 'upsert') {
        const out = [];
        for (const values of [payload].flat()) {
          const key = conflict && UNIQUE[table]?.(values);
          const same = key && rows(table).find((r) => UNIQUE[table](r) === key);
          if (same) {
            out.push(Object.assign(same, values));
            continue;
          }
          const { row, error } = insert(values);
          if (error) return { data: null, error };
          out.push(row);
        }
        return { data: one ? out[0] : out, error: null };
      }
      const found = rows(table).filter(hit);
      if (op === 'update') for (const row of found) Object.assign(row, payload);
      if (op === 'delete') tables[table] = rows(table).filter((r) => !found.includes(r));
      return { data: one ? (found[0] ?? null) : found, error: null };
    };
    const write = (name) => (values, options) => {
      op = name;
      payload = values;
      conflict = name === 'upsert' && Boolean(options);
      return builder;
    };
    const builder = {
      select: (_columns, options) => {
        head = Boolean(options?.head);
        return builder;
      },
      insert: write('insert'),
      upsert: write('upsert'),
      update: write('update'),
      delete: write('delete'),
      eq: (c, v) => add((r) => at(r, c) === v),
      neq: (c, v) => add((r) => at(r, c) !== v),
      is: (c, v) => add((r) => (at(r, c) ?? null) === v),
      gte: (c, v) => add((r) => at(r, c) >= v),
      lt: (c, v) => add((r) => at(r, c) != null && at(r, c) < v),
      in: (c, v) => add((r) => v.includes(at(r, c))),
      ilike: (c, v) =>
        add((r) => String(at(r, c)).toLowerCase().includes(v.replaceAll('%', '').toLowerCase())),
      // live.js's two: each day is compared as text, a null as "not".
      or: (text) =>
        add((r) =>
          text.split(',').some((part) => {
            const [, c, op, v] = /^(\w+)\.(\w+)\.(.*)$/.exec(part);
            const value = at(r, c) ?? null;
            if (op === 'is') return value === null;
            return value !== null && (op === 'gte' ? value >= v : value < v);
          }),
        ),
      not: (c, operator, v) => {
        if (operator === 'is') return add((r) => (at(r, c) ?? null) !== v);
        const list = v.slice(1, -1).split(',');
        return add((r) => !list.includes(at(r, c)));
      },
      order: (c, options) => {
        orders.push([c, options?.ascending !== false]);
        return builder;
      },
      limit: (n) => {
        range = [0, n - 1];
        return builder;
      },
      range: (start, end) => {
        range = [start, end];
        return builder;
      },
      single: () => {
        one = true;
        return builder;
      },
      maybeSingle: () => {
        one = true;
        return builder;
      },
      then: (ok, bad) => Promise.resolve().then(run).then(ok, bad),
    };
    return builder;
  }

  const rpc = async (name, args) => {
    if (name === 'publish_faq_set') {
      const set = rows('faq_sets').find((s) => s.id === args.p_set_id);
      if (!['ready', 'sent'].includes(set?.status)) return { data: false, error: null };
      for (const s of rows('faq_sets')) {
        if (s.page_id === set.page_id && s.status === 'published') s.status = 'replaced';
      }
      Object.assign(set, { status: 'published', published_at: new Date().toISOString() });
      return { data: true, error: null };
    }
    if (name === 'faq_page_results') return { data: rows('results')[0], error: null };
    if (name === 'start_faq_sets') {
      const sets = rows('faq_sets');
      const pages = args.p_page_ids.filter(
        (id) => !sets.some((s) => s.page_id === id && WORKING.includes(s.status)),
      );
      const open = sets.filter((s) => ['queued', 'measuring', 'review'].includes(s.status)).length;
      if (pages.length && open + pages.length > args.p_limit) {
        return { data: { full: true, open }, error: null };
      }
      let reopened = 0;
      for (const id of pages) {
        const past = sets.filter((s) => s.page_id === id);
        for (const s of past) if (s.status === 'failed') s.status = 'discarded';
        const last = past
          .filter((s) => rows('faq_items').some((i) => i.set_id === s.id && i.kind === 'chosen'))
          .at(-1);
        if (last?.status === 'discarded' && !last.written_at) {
          Object.assign(last, { status: 'review', error: null, attempts: 0, claimed_at: null });
          reopened += 1;
        } else {
          await from('faq_sets').insert({
            brand_id: args.p_brand_id,
            page_id: id,
            created_by: args.p_user_id,
          });
        }
      }
      const busy = args.p_page_ids.length - pages.length;
      const started = pages.length - reopened;
      return { data: { full: false, open, started, reopened, busy }, error: null };
    }
    if (name !== 'claim_faq_sets') throw new Error(`unexpected rpc ${name}`);
    const free = rows('faq_sets').filter(
      (s) => args.p_statuses.includes(s.status) && !s.claimed_at,
    );
    const mine = free.filter((s) => s.brand_id === free[0]?.brand_id);
    for (const set of mine) {
      set.claimed_at = new Date().toISOString();
      set.attempts += 1;
    }
    return { data: mine.map((s) => ({ ...s })), error: null };
  };

  return { db: { from, rpc }, rows, writes };
}

export const BRAND = '00000000-0000-4000-8000-00000000000a';
export const OTHER_BRAND = '00000000-0000-4000-8000-00000000000b';
export const ORG = '00000000-0000-4000-8000-0000000000aa';
export const PERSON = '00000000-0000-4000-8000-0000000000cc';

/** Brewline Coffee, with a catalog of two machines and one category page read. */
export const brewline = (over = {}) => ({
  brands: [
    {
      id: BRAND,
      name: 'Brewline Coffee',
      domain: 'brewline.example',
      website: 'https://brewline.example',
      language: 'en',
      region: 'US',
      organization_id: ORG,
      is_demo: false,
    },
  ],
  catalog_products: [
    {
      id: 'p1',
      brand_id: BRAND,
      title: 'Brewline One',
      url: 'https://brewline.example/products/one',
    },
    {
      id: 'p2',
      brand_id: BRAND,
      title: 'Brewline Duo',
      url: 'https://brewline.example/products/duo',
    },
  ],
  site_pages: [
    {
      brand_id: BRAND,
      url: 'https://brewline.example/collections/espresso-machines',
      title: 'Espresso machines | Brewline Coffee',
      h1: null,
      fetch_status: 200,
    },
  ],
  ...over,
});
