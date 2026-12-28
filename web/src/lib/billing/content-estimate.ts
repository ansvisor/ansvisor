import { FAQ_PAGES_PER_CONTENT } from '@/lib/content-usage';

/**
 * About how many pages AI usage writes or optimizes: the one estimate behind
 * the plan cards' line and the content packs (#3872), so they can't disagree.
 * Kept low on purpose (owner's decision, 2026-11-20), as the usage is shared
 * with Chat and agents, and longer pages take more of it.
 */

/** What Starter's monthly AI usage, the 1x that plans and packs are multiples of, is enough for. */
const PER_AI_USAGE = { pages: 25, optimizations: 50 };

export interface ContentEstimate {
  /** New pages, or… */
  pages: number;
  /** …optimized ones: the two share the same usage. */
  optimizations: number;
}

/** What `multiple` times Starter's monthly AI usage is roughly enough for. */
export function contentEstimate(multiple: number): ContentEstimate {
  return {
    pages: PER_AI_USAGE.pages * multiple,
    optimizations: PER_AI_USAGE.optimizations * multiple,
  };
}

/**
 * What a content pack (an AI usage top-up) is roughly enough for, from what it
 * grants: one of the kinds, not all of them. Pages with FAQs come from the
 * content opportunities it adds, whose allowance they share.
 */
export function packEstimate(pack: {
  multiplier: number;
  opportunities: number;
}): ContentEstimate & { faqPages: number } {
  return {
    ...contentEstimate(pack.multiplier),
    faqPages: pack.opportunities * FAQ_PAGES_PER_CONTENT,
  };
}

const PACK_SIZES = { 5: 'small', 10: 'medium', 20: 'large' } as const;

export type PackSize = (typeof PACK_SIZES)[keyof typeof PACK_SIZES];

/** The size a pack is sold as; null for one without a name, shown as its "+Nx". */
export function packSize(multiplier: number): PackSize | null {
  return PACK_SIZES[multiplier as keyof typeof PACK_SIZES] ?? null;
}

/** How many packs of one size a payment takes; the server refuses more. Buying again has no limit. */
export const MAX_PACKS_PER_SIZE = 10;

/** The packs in a cart: how many of each size, by its multiplier ("5", "10", "20"). */
export type PackCounts = Record<string, number>;

/** The packs of `sizes` in a cart, in their order, and what they cost together. */
export function packCart<T extends { multiplier: number; priceCents: number }>(
  sizes: readonly T[],
  counts: PackCounts,
): { lines: { pack: T; count: number; cents: number }[]; count: number; cents: number } {
  const lines = sizes
    .map((pack) => ({ pack, count: counts[pack.multiplier] ?? 0 }))
    .filter((line) => line.count > 0)
    .map((line) => ({ ...line, cents: line.pack.priceCents * line.count }));
  return {
    lines,
    count: lines.reduce((sum, line) => sum + line.count, 0),
    cents: lines.reduce((sum, line) => sum + line.cents, 0),
  };
}
