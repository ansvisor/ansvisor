/**
 * What a search action's signals say about its queries (AC queue 5, 12-10):
 * Google searches from Search Console (gsc_*), with their impressions,
 * clicks, average position, last week's clicks and the tracked prompt each
 * matches; or the searches AI engines ran while answering the brand's
 * prompts (fan-outs), with how many prompts and answers ran them.
 *
 * Read from what the nightly pass already stored on the signal's targets
 * (signals/library/detect.js, searchConsole and fanouts). A fan-out's
 * prompts and the competitor its answers name are read as the action opens
 * (work-context.js). No fetch and no model.
 */

import { expectedCtr } from '../../signals/library/classify.js';

/** The Search Console signals (classifyGscQuery). */
export const GSC_KINDS = Object.freeze(
  new Set(['gsc_demand_gap', 'search_ai_misalignment', 'gsc_low_ctr', 'gsc_risk', 'gsc_decline']),
);
/** The fan-out signals (classifyFanout). */
export const FANOUT_KINDS = Object.freeze(new Set(['fanout_gap', 'competitor_fanout_gap']));

/** Queries a step lists by name before "and N more". */
const LISTED = 3;

const str = (value) => (typeof value === 'string' ? value.trim() : '');
const list = (value) => (Array.isArray(value) ? value : []);
const num = (value) =>
  value === null || value === undefined || value === '' || !Number.isFinite(Number(value))
    ? null
    : Number(value);

/**
 * `{ origin, kind, queries, total, prompts, rival }`, or null for an action
 * not about queries or with no search signal. `origin` is `gsc` or
 * `fanout`; `kind` the signal's kind; `queries` the first few, `{ query,
 * impressions, clicks, position, prevClicks, ctr, expectedCtr, prompt,
 * promptId, prompts, answers, competitorOnly }` (the fields its origin
 * keeps, else null); `total` how many the action names; `prompts` the
 * tracked prompts the Search Console queries match, in order; `rival` the
 * competitor a fan-out's answers name most, from `work.fanoutRival`.
 */
export function searchFacts(payload = {}, signals = [], work = null) {
  const found = list(signals).filter(
    (signal) => signal && (GSC_KINDS.has(signal.kind) || FANOUT_KINDS.has(signal.kind)),
  );
  if (found.length === 0 || str(payload.targetEntity) !== 'queries') return null;
  const signal = found.find((s) => GSC_KINDS.has(s.kind)) ?? found[0];
  const origin = GSC_KINDS.has(signal.kind) ? 'gsc' : 'fanout';

  // The action's targets keep each signal target's fields; a signal's own
  // targets fill in for an action that kept only names.
  const stored = new Map();
  for (const s of found) {
    for (const target of list(s.payload?.targets)) {
      const key = str(target?.id) || str(target?.label);
      if (key && !stored.has(key.toLowerCase())) stored.set(key.toLowerCase(), target);
    }
  }
  const targets = list(payload.targets).length ? list(payload.targets) : [...stored.values()];
  const seen = new Set();
  const all = [];
  for (const target of targets) {
    const query = str(target?.label) || str(target?.id);
    if (!query || seen.has(query.toLowerCase())) continue;
    seen.add(query.toLowerCase());
    const row = { ...(stored.get(query.toLowerCase()) ?? {}), ...target };
    const impressions = num(row.impressions);
    const clicks = num(row.clicks);
    const position = num(row.position);
    all.push({
      query,
      impressions,
      clicks,
      position,
      prevClicks: num(row.prevClicks),
      ctr: impressions && clicks !== null ? clicks / impressions : null,
      expectedCtr: position !== null ? expectedCtr(position) : null,
      prompt: str(row.prompt) || null,
      promptId: str(row.promptId) || null,
      prompts: num(row.prompts),
      answers: num(row.answers),
      competitorOnly: num(row.competitorOnly),
    });
  }
  if (all.length === 0) return null;

  const rival = work?.fanoutRival && str(work.fanoutRival.name) ? work.fanoutRival : null;
  return {
    origin,
    kind: signal.kind,
    queries: all.slice(0, LISTED),
    total: Math.max(all.length, num(payload.targetCount) ?? 0),
    prompts: [...new Set(all.map((row) => row.prompt).filter(Boolean))],
    rival:
      origin === 'fanout' && rival
        ? { name: str(rival.name), answers: num(rival.answers), read: num(rival.read) }
        : null,
  };
}
