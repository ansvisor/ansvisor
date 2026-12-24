/**
 * The brand's stored topic ideas (topic_suggestions), as the places that
 * show them order and link them (topic suggestions mockup, 2026-12-11):
 * "Discover new areas" on Prompts › Suggestions, the Topics tab's strip and
 * Today's next step in a brand's first days.
 */

/** Where the ideas are worked on: the Suggestions tab's card, which the hash brings back and scrolls to. */
export const DISCOVER_TOPICS_ID = 'discover-topics';
export const DISCOVER_TOPICS_HREF = `/dashboard/prompts/suggestions#${DISCOVER_TOPICS_ID}`;

/**
 * Measured ideas first, as the refresh writes them: the brand's catalog,
 * Search Console, GA4, the AI engines' own searches, then the model's research.
 */
const SOURCE_RANK: Record<string, number> = { catalog: 0, gsc: 1, ga: 2, fanout: 3, llm: 4 };

/** The ideas strongest first; the order they came in otherwise. */
export function byIdeaStrength<T extends { source: string }>(ideas: readonly T[]): T[] {
  return [...ideas].sort((a, b) => (SOURCE_RANK[a.source] ?? 9) - (SOURCE_RANK[b.source] ?? 9));
}
