import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

/**
 * The Shelf's catalog rules, which live in SQL, run on a real Postgres with
 * real dates: a throwaway one of its own in a temporary folder, reached over
 * a socket only. Skipped where Postgres isn't installed; CI's machines have it.
 */

const HERE = dirname(fileURLToPath(import.meta.url));
const MIGRATIONS = join(HERE, '../../../../supabase/migrations');
const fixture = (name) => join(HERE, '__fixtures__', name);

/** The folder of Postgres' programs, one that runs, or null: POSTGRES_BIN first. */
function postgresBin() {
  const debian = '/usr/lib/postgresql';
  const versions = existsSync(debian) ? readdirSync(debian).sort((a, b) => b - a) : [];
  const dirs = [
    process.env.POSTGRES_BIN,
    ...versions.map((version) => join(debian, version, 'bin')),
    '/opt/homebrew/bin',
    '/usr/local/bin',
  ].filter(Boolean);
  const runs = (path) => spawnSync(path, ['-V'], { stdio: 'ignore' }).status === 0;
  return (
    dirs.find((path) => ['initdb', 'postgres', 'psql'].every((p) => runs(join(path, p)))) ?? null
  );
}

const bin = postgresBin();
let dir;

const run = (program, args) =>
  execFileSync(join(bin, program), args, {
    encoding: 'utf8',
    env: { ...process.env, LC_ALL: 'C', PGTZ: 'UTC' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
const psql = (...args) =>
  run('psql', ['-h', dir, '-U', 'postgres', '-qAt', '-v', 'ON_ERROR_STOP=1', ...args]);

/** A migration by its name, whatever its number. */
const migration = (name) =>
  join(
    MIGRATIONS,
    readdirSync(MIGRATIONS).find((file) => file.endsWith(`_${name}.sql`)),
  );

/** A rule's answer for a fixture's brand (its last letter). */
const read = (rule, brand) =>
  JSON.parse(psql('-c', `select public.${rule}('00000000-0000-0000-0000-00000000000${brand}')`));

/** Titles in the fixture that must be listed. */
const expected = (file) => [
  ...new Set([...readFileSync(fixture(file), 'utf8').matchAll(/'(YES[^']*)'/g)].map((m) => m[1])),
];

describe.skipIf(!bin)('the catalog rules on a real Postgres', () => {
  beforeAll(() => {
    // Under /tmp: a socket's path has a short limit.
    dir = mkdtempSync('/tmp/shopping-rules-');
    const data = join(dir, 'data');
    run('initdb', ['-U', 'postgres', '-A', 'trust', '-E', 'UTF8', '-N', '-D', data]);
    run('pg_ctl', [
      ...['-D', data, '-w', '-l', join(dir, 'log')],
      ...['-o', `-k ${dir} -c listen_addresses='' -c fsync=off`, 'start'],
    ]);
    psql('-f', fixture('catalog-tables.sql'));
    psql('-f', migration('shopping_price_differences'));
    psql('-f', migration('shopping_sold_out_products'));
    psql('-f', fixture('price-differences.sql'));
    psql('-f', fixture('sold-out-products.sql'));
    psql('-f', fixture('best-sellers.sql'));
    // Twice: a migration may be applied again.
    psql('-f', migration('shopping_best_sellers'));
    psql('-f', migration('shopping_best_sellers'));
  }, 60_000);

  afterAll(() => {
    if (!dir) return;
    try {
      run('pg_ctl', ['-D', join(dir, 'data'), '-m', 'immediate', 'stop']);
    } catch {
      // It never started: beforeAll's own error says why.
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('lists exactly the products AI shows at a wrong price', () => {
    const listed = ['a', 'b', 'c'].flatMap((b) => read('shopping_price_differences', b).products);
    expect(listed.map((p) => p.title).sort()).toEqual(expected('price-differences.sql').sort());
  });

  it('never counts more days than it reads', () => {
    const { products } = read('shopping_price_differences', 'a');
    expect(products[0]).toMatchObject({ title: 'YES 8 dates of cards', days: 7 });
  });

  it('counts the days only of the platforms and countries that still differ', () => {
    const { products } = read('shopping_price_differences', 'a');
    const of = (title) => products.find((p) => p.title === `YES ${title}`);
    // Three wrong days on the one that is right now: none of them counts.
    expect(of('one platform still wrong')).toMatchObject({ days: 1, platform: 'copilot' });
    expect(of('one country still wrong')).toMatchObject({ days: 1, region: 'PR' });
    expect(of('two platforms still wrong')).toMatchObject({ days: 2 });
  });

  it('lists exactly the products AI showed after they sold out', () => {
    const { products, shown, total } = read('shopping_sold_out_products', 'd');
    expect(products.map((p) => p.title).sort()).toEqual(expected('sold-out-products.sql').sort());
    expect(total).toBe(products.length);
    expect(shown).toBeGreaterThan(total);
  });

  it('counts only the answers, days and questions since a product sold out', () => {
    const { products } = read('shopping_sold_out_products', 'd');
    const of = (title) => products.find((p) => p.title === `YES ${title}`);
    expect(of('gone all along')).toMatchObject({ answers: 4, days: 3, prompt_count: 3 });
    // Shown on seven days, on one of them after it sold out: no action from it.
    expect(of('bestseller, one answer since')).toMatchObject({
      answers: 1,
      days: 1,
      prompts: ['Q4'],
    });
    expect(of('since two and a half days')).toMatchObject({ answers: 3, days: 3 });
    expect(of('since its last size left')).toMatchObject({ answers: 2, days: 2 });
    expect(of('eight dates of answers')).toMatchObject({ days: 7 });
    expect(of('two platforms on one day')).toMatchObject({
      answers: 2,
      days: 1,
      platforms: ['chatgpt-shopping', 'copilot'],
    });
  });

  it('offers products in stock from the narrowest category, and dates the stock', () => {
    const { products } = read('shopping_sold_out_products', 'd');
    const of = (title) => products.find((p) => p.title === `YES ${title}`);
    expect(of('gone all along').alternatives.map((a) => a.title)).toEqual(['no: down in stock']);
    const old = of('old stock, no category');
    expect(old.alternatives).toEqual([]);
    expect(Math.round((Date.now() - Date.parse(old.stock_as_of)) / 86_400_000)).toBe(9);
  });

  it('lists exactly the best sellers no answer showed, from one source of sales', () => {
    const reads = ['e', 'f', '1'].map((brand) => read('shopping_best_sellers', brand));
    expect(reads.map((r) => r.source)).toEqual(['store', 'analytics', 'marketplace']);
    expect(
      reads
        .flatMap((r) => r.products)
        .map((p) => p.title)
        .sort(),
    ).toEqual(expected('best-sellers.sql').sort());
  });

  it('adds up a product its own way: units, revenue in its main currency, stock', () => {
    const { products, best, sold_out, unmatched } = read('shopping_best_sellers', 'e');
    expect(products.map((p) => [p.title, p.units, p.revenue, p.currency, p.stock])).toEqual([
      ['YES top', 12, 1000, 'TRY', 'in_stock'],
      ['YES by its variant', 8, null, 'TRY', 'low'],
      ['YES by its SKU', 7, 70, 'TRY', null],
      ['YES shown long ago', 6, 60, 'TRY', 'in_stock'],
    ]);
    expect(products[0]).toMatchObject({
      url: 'https://s.example/1',
      categories: ['Kitchen > Mugs'],
    });
    // Shown, sold out and the twins are best sellers too; a removed product isn't.
    expect({ best, sold_out, unmatched }).toEqual({ best: 8, sold_out: 1, unmatched: 2 });
    const analytics = read('shopping_best_sellers', 'f');
    expect(analytics.products[0]).toMatchObject({ units: 7, revenue: 70.5, currency: 'USD' });
    expect(analytics.unmatched).toBe(1);
  });

  it('hands over the prompts asked in these days, and those not answered yet', () => {
    const { prompts } = read('shopping_best_sellers', 'e');
    expect(prompts.map((p) => [p.text, p.answered]).sort()).toEqual([
      ['best mugs', true],
      ['paused, answered', true],
      ['waiting for its answers', false],
    ]);
  });

  it('says there are no sales, and nothing to who cannot see the brand', () => {
    expect(read('shopping_best_sellers', '2')).toMatchObject({
      source: null,
      best: 0,
      products: [],
      prompts: [],
    });
    const refused = psql(
      '-c',
      "set request.jwt.claim.role = 'authenticated'",
      '-c',
      "select public.shopping_best_sellers('00000000-0000-0000-0000-00000000000e') is null",
    );
    expect(refused.trim()).toBe('t');
  });
});
