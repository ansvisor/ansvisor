/**
 * Match stored shopping cards again to their brand, a competitor or neither
 * (00577), with each brand's names, other names, domains and competitors as
 * they are now (lib/shopping-card-rematch.js).
 *
 * Run: `node src/scripts/rematch-shopping-cards.js --brand <id> [--dry-run]`
 *   or `node src/scripts/rematch-shopping-cards.js --all [--from-brand <id>] [--dry-run]`
 *
 * --brand: one brand. --all: every brand, one at a time
 * in id order; --from-brand resumes at that brand (as the last line printed
 * says). Each brand's cards are read newest first, REMATCH_PAGE at a time,
 * and only the cards whose match changed are written, through
 * set_shopping_card_brand_matches, which touches that brand's cards only.
 * Idempotent: run again, it writes nothing; a stopped run is run again (or
 * resumed with --from-brand). --dry-run reads and counts, and writes nothing.
 *
 * Saving a brand in Settings, changing its domains or its competitors starts
 * the same match for that brand on the API: this is for brands nobody saves.
 */
import 'dotenv/config';
import supabaseAdmin from '../config/supabase.js';
import { rematchBrandShoppingCards } from '../lib/shopping-card-rematch.js';

/** Brands read a page, for --all. */
const BRAND_PAGE = 200;

function arg(name) {
  const at = process.argv.indexOf(name);
  return at === -1 ? null : (process.argv[at + 1] ?? null);
}

/** The brand ids, in id order, from `fromId` on (all of them without). */
async function* allBrandIds(fromId) {
  let after = null;
  for (;;) {
    let query = supabaseAdmin.from('brands').select('id').order('id').limit(BRAND_PAGE);
    if (after) query = query.gt('id', after);
    else if (fromId) query = query.gte('id', fromId);
    const { data, error } = await query;
    if (error) throw new Error(`brands read: ${error.message}`);
    for (const row of data ?? []) yield row.id;
    if (!data || data.length < BRAND_PAGE) return;
    after = data[data.length - 1].id;
  }
}

/**
 * A db that reads as supabaseAdmin and writes nothing: its rpc answers with
 * the number of changes it was given.
 */
const dryDb = {
  from: (table) => supabaseAdmin.from(table),
  rpc: async (_name, args) => ({ data: (args?.p_matches ?? []).length, error: null }),
};

async function rematchOne(brandId, dryRun) {
  const result = await rematchBrandShoppingCards(brandId, {
    db: dryRun ? dryDb : supabaseAdmin,
    // A dry run doesn't match the catalog either.
    ...(dryRun ? { matchCatalog: () => undefined } : {}),
    onPage: ({ cards, changed }) =>
      process.stdout.write(`\r[rematch] ${brandId}: ${cards} cards, ${changed} changed`),
  });
  process.stdout.write('\n');
  if (!result) console.log(`[rematch] ${brandId}: brand not found, skipped`);
  else
    console.log(
      `[rematch] ${brandId}: ${result.cards} cards, ${result.changed} ${dryRun ? 'would change' : 'changed'}, ${result.own} now the brand's own`,
    );
  return result;
}

async function main() {
  const dryRun = process.argv.includes('--dry-run');
  const brandId = arg('--brand');
  if (brandId) {
    await rematchOne(brandId, dryRun);
    return;
  }
  if (!process.argv.includes('--all')) {
    console.error('Usage: --brand <id> | --all [--from-brand <id>] [--dry-run]');
    process.exit(1);
  }
  let total = 0;
  for await (const id of allBrandIds(arg('--from-brand'))) {
    console.log(`[rematch] brand ${id} (resume with --from-brand ${id})`);
    const result = await rematchOne(id, dryRun);
    total += result?.changed ?? 0;
  }
  console.log(`[rematch] done: ${total} cards ${dryRun ? 'would change' : 'changed'}`);
}

main().catch((err) => {
  console.error('[rematch] failed:', err?.message ?? err);
  process.exit(1);
});
