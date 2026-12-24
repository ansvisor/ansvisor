/**
 * A brand's stored shopping cards matched again (00577): to the brand, one of
 * its competitors or neither, with its names, other names (00575), domains
 * and competitors as they are now.
 *
 * A card's match (matched_brand_id, matched_brand_role) is decided when it is
 * stored (shopping-cards.js matchCardBrand). A brand renamed ("Lacoste
 * (Eren)" → "Lacoste"), given other names or another domain, or one whose
 * competitors changed, kept the old matches on every card stored before, and
 * the Shelf said "You're not on this shelf" beside its own product. So after
 * such a change every stored card of the brand is matched again by today's
 * matchCardBrand, newest first, a page at a time, and the matches that changed
 * are written through set_shopping_card_brand_matches (00577), which only
 * touches that brand's cards. Cards that became the brand's own are then
 * matched to its catalog (card-match.js matchBrandLater).
 *
 * Started by the API in the background: after Settings saves the brand
 * (POST /api/brands/:id/recount, or /api/internal/rematch-shopping-cards for
 * a save, a competitor or a domain change), and for one brand or all by
 * scripts/rematch-shopping-cards.js. Idempotent: a card whose match is right
 * isn't written, so a run repeated writes nothing; one stopped part-way is
 * simply run again (or resumed from its cursor).
 */

import supabaseAdmin from '../config/supabase.js';
import { logger } from './logger.js';
import { readBrandAliases } from './brand-aliases-read.js';
import { matchCardBrand } from './shopping-cards.js';
import { matchBrandLater } from './catalog/card-match.js';
import { readMergedCompetitors } from './competitor-aliases.js';

/** Cards read (and their changes written) a page. */
export const REMATCH_PAGE = 500;

/** A pause between pages, as this shares the database with live pages. */
export const REMATCH_PAUSE_MS = 100;

const CARD_COLUMNS =
  'id, created_at, product_brand, product_title, merchant_domain, matched_brand_id, matched_brand_role';

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * The brand and its competitors as tracking matches a card with them, and
 * the ids of its merged competitors (00543), or null when the brand is gone.
 * Throws when one can't be read: matched without its domains or competitors,
 * cards would lose their matches.
 */
export async function cardMatchContext(brandId, { db = supabaseAdmin } = {}) {
  const [brandRes, domainsRes, competitorsRes, aliases, merged] = await Promise.all([
    db.from('brands').select('id, name').eq('id', brandId).maybeSingle(),
    db.from('brand_domains').select('domain').eq('brand_id', brandId),
    db.from('competitors').select('id, name, domain').eq('brand_id', brandId),
    readBrandAliases(brandId),
    readMergedCompetitors(brandId),
  ]);
  for (const res of [brandRes, domainsRes, competitorsRes]) {
    if (res.error) throw new Error(res.error.message);
  }
  if (!brandRes.data) return null;
  return {
    brand: {
      brandId,
      brandName: brandRes.data.name,
      domains: (domainsRes.data ?? []).map((d) => d.domain).filter(Boolean),
      aliases,
    },
    competitors: (competitorsRes.data ?? []).map((c) => ({
      id: c.id,
      name: c.name,
      domain: c.domain || null,
    })),
    mergedIds: new Set((merged ?? []).map((row) => row.id)),
  };
}

/**
 * The cards whose match differs from today's: `{ id, matched_brand_id, role }`
 * for each, as set_shopping_card_brand_matches takes them. A card matched to
 * a competitor since merged into another (00543) keeps it, as a merged
 * competitor's history stays under its own id, unless it is now the brand's
 * own. Pure.
 *
 * @param {Set<string>} [mergedIds] the brand's merged competitors' ids
 */
export function cardMatchChanges(cards, brand, competitors, mergedIds = new Set()) {
  const changes = [];
  for (const card of cards ?? []) {
    const next = matchCardBrand(card, brand, competitors);
    if (mergedIds.has(card.matched_brand_id) && next.matched_brand_role !== 'own') continue;
    if (
      (card.matched_brand_id ?? null) !== next.matched_brand_id ||
      card.matched_brand_role !== next.matched_brand_role
    ) {
      changes.push({
        id: card.id,
        matched_brand_id: next.matched_brand_id,
        role: next.matched_brand_role,
      });
    }
  }
  return changes;
}

/** The PostgREST filter for the cards after `cursor`, newest first. */
export function afterCursor(cursor) {
  return `created_at.lt."${cursor.createdAt}",and(created_at.eq."${cursor.createdAt}",id.lt.${cursor.id})`;
}

/**
 * Matches all of the brand's stored cards again and writes those that
 * changed. Resolves to `{ cards, changed, own, cursor }`: the cards read,
 * those written, those now the brand's own, and the last card read (to
 * resume from), or null when the brand is gone. Throws on a read or write
 * that fails; what was written before stays written.
 *
 * @param {string} brandId
 * @param {{ db?: object, pageSize?: number, pauseMs?: number,
 *   cursor?: { createdAt: string, id: string } | null,
 *   onPage?: (progress: { cards: number, changed: number, cursor: object }) => void,
 *   matchCatalog?: (brandId: string) => unknown }} [options]
 */
export async function rematchBrandShoppingCards(
  brandId,
  {
    db = supabaseAdmin,
    pageSize = REMATCH_PAGE,
    pauseMs = REMATCH_PAUSE_MS,
    cursor = null,
    onPage,
    matchCatalog = matchBrandLater,
  } = {},
) {
  const context = await cardMatchContext(brandId, { db });
  if (!context) return null;
  const { brand, competitors, mergedIds } = context;
  let at = cursor;
  let cards = 0;
  let changed = 0;
  let own = 0;
  for (;;) {
    let query = db
      .from('prompt_result_shopping_cards')
      .select(CARD_COLUMNS)
      .eq('brand_id', brandId);
    if (at) query = query.or(afterCursor(at));
    const { data: rows, error } = await query
      .order('created_at', { ascending: false })
      .order('id', { ascending: false })
      .limit(pageSize);
    if (error) throw new Error(`shopping cards read: ${error.message}`);
    const page = rows ?? [];
    const changes = cardMatchChanges(page, brand, competitors, mergedIds);
    if (changes.length) {
      const { data, error: writeError } = await db.rpc('set_shopping_card_brand_matches', {
        p_brand_id: brandId,
        p_matches: changes,
      });
      if (writeError) throw new Error(`set_shopping_card_brand_matches: ${writeError.message}`);
      changed += Number(data ?? 0);
      own += changes.filter((change) => change.role === 'own').length;
    }
    cards += page.length;
    if (page.length) {
      const last = page[page.length - 1];
      at = { createdAt: last.created_at, id: last.id };
      onPage?.({ cards, changed, cursor: at });
    }
    if (page.length < pageSize) break;
    if (pauseMs) await sleep(pauseMs);
  }
  // The cards that became the brand's own, matched to its catalog's products.
  if (own > 0) await matchCatalog(brandId);
  return { cards, changed, own, cursor: at };
}

/** Per brand on this server: the run going on, and whether to run once more. */
const running = new Map();

/**
 * Starts matching the brand's cards again in the background, or, while a run
 * goes on, asks for one more once it ends (with the names as they are then,
 * so the last save always counts). Returns at once; `done` settles when the
 * brand has no run left (for tests) and never rejects: a failure is logged.
 *
 * @param {string} brandId
 * @param {Parameters<typeof rematchBrandShoppingCards>[1]} [options]
 * @returns {{ started: boolean, done: Promise<void> }}
 */
export function startShoppingCardRematch(brandId, options) {
  const current = running.get(brandId);
  if (current) {
    current.again = true;
    return { started: false, done: current.done };
  }
  const state = { again: false, done: null };
  running.set(brandId, state);
  state.done = (async () => {
    try {
      do {
        state.again = false;
        const started = Date.now();
        try {
          const result = await rematchBrandShoppingCards(brandId, options);
          logger.info(
            { brandId, ...(result ?? { gone: true }), ms: Date.now() - started },
            '[card-rematch] shopping cards matched again',
          );
        } catch (err) {
          logger.error(
            { err: { name: err?.name, message: err?.message }, brandId },
            '[card-rematch] failed part-way',
          );
        }
      } while (state.again);
    } finally {
      running.delete(brandId);
    }
  })();
  return { started: true, done: state.done };
}

/** For tests: forget the runs going on. */
export function resetShoppingCardRematches() {
  running.clear();
}
