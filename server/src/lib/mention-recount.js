/**
 * A stored answer's mentions, counted again by today's response parser: the
 * backfills that fix how answers were counted (backfill-mention-counts.js)
 * rewrite what it derives.
 *
 *   - mention_count, visibility_score, mention_position, mentioned_entity_count,
 *     mention_place, mention_forms
 *   - mention_count, visibility_score, mention_position, mention_place and
 *     mention_forms of each existing competitor_mentions entry whose competitor still exists
 *   - with `cleanMarkup`, the answer text itself without ChatGPT's
 *     `<Entity …/>` tags (entity-markup.js), as new answers are saved
 *
 * Sentiment is not re-analysed here: an answer that now counts as mentioning
 * the brand keeps the 'neutral' it was stored with; a brand's recount
 * (brand-recount.js) then reads it, up to a cap. One that no longer
 * mentions it is 'neutral', as an answer is saved (cloro-result-handler.js):
 * a brand named only in an entity tag's disambig had its sentiment read.
 */
import { competitorsAt } from './merged-names.js';
import { stripEntityMarkup } from './entity-markup.js';
import { parseResponse } from './response-parser.js';

/**
 * The row's new values, or null when nothing changes. A competitor's merged
 * names (00543, loadTrackedCompetitors) count only in answers from its merge
 * on (the row's created_at), as tracking counted them.
 */
export function recountRow(row, brandInfo, trackedCompetitors, { cleanMarkup = false } = {}) {
  const competitors = competitorsAt(trackedCompetitors, row.created_at);
  const response = cleanMarkup ? stripEntityMarkup(row.response ?? '') : (row.response ?? '');
  const answer = { text: response, citations: Array.isArray(row.citations) ? row.citations : [] };
  let sentiment = row.sentiment ?? 'neutral';
  let metrics = parseResponse(answer, brandInfo, sentiment, competitors);
  if (metrics.mentionCount === 0 && sentiment !== 'neutral') {
    sentiment = 'neutral';
    metrics = parseResponse(answer, brandInfo, sentiment, competitors);
  }
  const fresh = new Map(metrics.competitorMentions.map((m) => [m.competitor_id, m]));
  const entries = Array.isArray(row.competitor_mentions) ? row.competitor_mentions : [];
  const competitorMentions = entries.map((entry) => {
    const m = fresh.get(entry.competitor_id);
    if (!m) return entry;
    const next = {
      ...entry,
      mention_count: m.mention_count,
      visibility_score: m.visibility_score,
      mention_position: m.mention_position,
      ...(m.mention_place
        ? { mention_place: m.mention_place, mention_forms: m.mention_forms }
        : {}),
    };
    // A competitor the answer no longer names keeps no sentiment (00688).
    if (m.mention_count <= 0) {
      delete next.sentiment;
      delete next.sentiment_reason;
      delete next.mention_place;
      delete next.mention_forms;
    }
    return next;
  });

  const next = {
    mention_count: metrics.mentionCount,
    visibility_score: metrics.visibilityScore,
    mention_position: metrics.mentionPosition,
    mentioned_entity_count: metrics.mentionedEntityCount,
    mention_place: metrics.mentionPlace,
    mention_forms: metrics.mentionForms,
    competitor_mentions: competitorMentions,
  };
  // Only a text the tags came out of, and a sentiment that moved, are written back.
  if (cleanMarkup && response !== (row.response ?? '')) next.response = response;
  if (sentiment !== (row.sentiment ?? 'neutral')) next.sentiment = sentiment;
  const unchanged =
    next.response === undefined &&
    next.sentiment === undefined &&
    next.mention_count === row.mention_count &&
    next.visibility_score === row.visibility_score &&
    next.mention_position === row.mention_position &&
    next.mentioned_entity_count === row.mentioned_entity_count &&
    next.mention_place === (row.mention_place ?? null) &&
    JSON.stringify(next.mention_forms) === JSON.stringify(row.mention_forms ?? null) &&
    JSON.stringify(competitorMentions) === JSON.stringify(entries);
  return unchanged ? null : next;
}
