import { checkCountries } from '@/lib/shopping/feed-countries';
import type { FeedFormat, FeedRecord } from './records';
import { ACCEPTED_NAMES, OTHER_NAMES, REQUIRED_FIELDS, type RequiredField } from './schema';
import { checkAvailability, checkPrice, countriesOf, isWebAddress } from './values';

/**
 * A product feed checked against what OpenAI's schema asks of every product
 * (#3857), a product at a time. The countries follow the same rules as
 * Product Visibility's Readiness (lib/shopping/feed-countries.ts).
 */

/** Products shown under a problem on the page. */
export const EXAMPLES = 3;
/** Products kept under a problem for the file to download. */
export const MAX_LISTED = 20_000;

export type ProblemKind =
  | 'missing'
  | 'rename'
  | 'format'
  | 'unreadable'
  | 'repeatedId'
  | 'address'
  | 'noCurrency'
  | 'price'
  | 'availability'
  | 'country'
  | 'currency';

/** One product with a problem: what its feed says, and that written right when it can be told. */
export interface ProblemItem {
  row: number;
  id: string;
  title: string;
  found: string;
  meant: string | null;
  /** The countries a price's currency isn't used in. */
  countries?: string[];
}

export interface Problem {
  kind: ProblemKind;
  field: RequiredField | null;
  /** What it touches: the whole file, some products, or something to check that may be fine. */
  scope: 'file' | 'products' | 'check';
  products: number;
  items: ProblemItem[];
  /** For `rename`: the file's names and OpenAI's. */
  names?: { from: string; to: string }[];
}

export interface FeedReport {
  format: FeedFormat;
  products: number;
  problems: Problem[];
  /** Products with something missing or wrong, beyond what touches the whole file. */
  wrong: number;
  /** Products with something to check. */
  toCheck: number;
}

const MAX_TEXT = 200;
const clip = (text: string) => (text.length > MAX_TEXT ? `${text.slice(0, MAX_TEXT)}…` : text);
const keyOf = (name: string) =>
  name
    .trim()
    .toLowerCase()
    .replace(/^g:/, '')
    .replace(/[\s-]+/g, '_');

/** In the order they're worth fixing. */
const ORDER: ProblemKind[] = [
  'format',
  'missing',
  'rename',
  'unreadable',
  'repeatedId',
  'price',
  'noCurrency',
  'availability',
  'address',
  'country',
  'currency',
];
const SCOPES = ['file', 'products', 'check'] as const;

export function createFeedCheck(format: FeedFormat) {
  const problems = new Map<string, Problem>();
  const renames = new Map<string, string>();
  const firstRowOf = new Map<string, number>();
  /** For each product, one bit per missing field and one for any other problem: read at the end. */
  const OTHER = 1 << REQUIRED_FIELDS.length;
  const masks = new Map<number, number>();
  let products = 0;
  let toCheck = 0;

  /** Which of the file's names holds a field: worked out once for each name. */
  const known = new Map<string, { field: RequiredField; rank: number } | null>();
  const fieldNamed = (name: string) => {
    let found = known.get(name);
    if (found === undefined) {
      const key = keyOf(name);
      found = null;
      for (const field of REQUIRED_FIELDS) {
        const names = [field, ...(ACCEPTED_NAMES[field] ?? []), ...(OTHER_NAMES[field] ?? [])];
        const rank = names.indexOf(key);
        if (rank >= 0) found = { field, rank };
      }
      known.set(name, found);
    }
    return found;
  };

  const add = (
    kind: ProblemKind,
    field: RequiredField | null,
    scope: Problem['scope'],
    item: ProblemItem,
  ) => {
    const key = `${kind}:${field ?? ''}`;
    let problem = problems.get(key);
    if (!problem) {
      problem = { kind, field, scope, products: 0, items: [] };
      problems.set(key, problem);
    }
    problem.products += 1;
    if (problem.items.length < MAX_LISTED) problem.items.push(item);
  };

  return {
    add({ row, fields, unreadable }: FeedRecord) {
      products += 1;
      if (unreadable) {
        masks.set(OTHER, (masks.get(OTHER) ?? 0) + 1);
        add('unreadable', null, 'products', { row, id: '', title: '', found: '', meant: null });
        return;
      }
      const read: Partial<
        Record<RequiredField, { name: string; rank: number; value: string | string[] }>
      > = {};
      for (const [name, value] of fields) {
        const at = fieldNamed(name);
        const before = at && read[at.field];
        if (at && (!before || at.rank < before.rank))
          read[at.field] = { name, rank: at.rank, value };
      }
      const text = (field: RequiredField) => {
        const value = read[field]?.value;
        return (typeof value === 'string' ? value : (value?.[0] ?? '')).trim();
      };
      const id = text('item_id');
      const named = { row, id: clip(id), title: clip(text('title')) };
      const countries = countriesOf(read.target_countries?.value);
      let mask = 0;
      const wrong = (
        kind: ProblemKind,
        field: RequiredField,
        found: string,
        meant: string | null,
      ) => {
        mask |= OTHER;
        add(kind, field, 'products', { ...named, found: clip(found), meant });
      };

      REQUIRED_FIELDS.forEach((field, bit) => {
        const from = read[field];
        if (from) {
          const right = [field, ...(ACCEPTED_NAMES[field] ?? [])];
          if (!(right as string[]).includes(from.name)) renames.set(from.name, field);
        }
        if (field === 'target_countries' ? countries.length > 0 : text(field)) return;
        mask |= 1 << bit;
        add('missing', field, 'products', { ...named, found: '', meant: null });
      });

      if (id) {
        const first = firstRowOf.get(id);
        if (first === undefined) firstRowOf.set(id, row);
        else wrong('repeatedId', 'item_id', id, null);
      }
      for (const field of ['url', 'image_url'] as const) {
        const address = text(field);
        if (address && !isWebAddress(address)) wrong('address', field, address, null);
      }
      const price = text('price');
      const { problem, meant, currency } = price
        ? checkPrice(price)
        : { problem: null, meant: null, currency: null };
      if (problem) wrong(problem === 'noCurrency' ? 'noCurrency' : 'price', 'price', price, meant);
      const availability = text('availability');
      const stock = availability ? checkAvailability(availability) : null;
      if (stock) wrong('availability', 'availability', availability, stock.meant);

      const { invalid, mismatched } = checkCountries({ countries, currency });
      if (invalid.length) {
        const right = invalid.map((code) => code.meant);
        wrong(
          'country',
          'target_countries',
          invalid.map(({ code }) => code).join(', '),
          right.every((code) => code !== null) ? [...new Set(right)].join(', ') : null,
        );
      }
      if (mismatched.length) {
        toCheck += 1;
        add('currency', 'price', 'check', {
          ...named,
          found: clip(price),
          meant: null,
          countries: mismatched,
        });
      }
      if (mask) masks.set(mask, (masks.get(mask) ?? 0) + 1);
    },

    finish(): FeedReport {
      let everywhere = 0;
      for (const problem of problems.values()) {
        if (problem.kind !== 'missing' || problem.products !== products) continue;
        problem.scope = 'file';
        everywhere |= 1 << REQUIRED_FIELDS.indexOf(problem.field!);
      }
      const none = { field: null, scope: 'file', products, items: [] } as const;
      const all: Problem[] = [...problems.values()];
      if (format === 'xml' && products) all.push({ ...none, items: [], kind: 'format' });
      if (renames.size) {
        const names = [...renames].map(([from, to]) => ({ from, to }));
        all.push({ ...none, items: [], kind: 'rename', names });
      }
      const place = ({ scope, kind, field }: Problem) =>
        SCOPES.indexOf(scope) * 1000 +
        ORDER.indexOf(kind) * 20 +
        (field ? REQUIRED_FIELDS.indexOf(field) : 0);
      let wrong = 0;
      for (const [mask, count] of masks) if (mask & ~everywhere) wrong += count;
      return {
        format,
        products,
        problems: all.sort((a, b) => place(a) - place(b)),
        wrong,
        toCheck,
      };
    },
  };
}
