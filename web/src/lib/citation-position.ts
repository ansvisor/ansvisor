/**
 * Citation position (#3646): where the brand's own site first appears among
 * an answer's sources, 1 being the first source shown. Each answer's rank is
 * stored with it (prompt_results.citation_position, 00662); this averages it
 * over the answers that cite the brand, per prompt and per platform, with the
 * change against the period of the same length just before.
 *
 * Pure on purpose: the reads (lib/citation-position-read.ts) hand over the
 * rows citation_position_summary returns, and this turns them into figures.
 * Lower is better, as with Positions: a delta above 0 means the brand's site
 * moved up the list.
 */

/** One row of citation_position_summary: a platform's sums (and a prompt's, by prompt). */
export interface CitationPositionRow {
  promptId: string | null;
  platform: string;
  /** Answers in the window that cite the brand. */
  answers: number;
  /** Sum of those answers' ranks. */
  positionSum: number;
  prevAnswers: number;
  prevPositionSum: number;
}

export interface CitationPositionFigure {
  /** Average rank over the cited answers in the window; null when none cite the brand. */
  avg: number | null;
  /** The same over the period before; null when none cited it then. */
  previous: number | null;
  /** previous − avg: above 0 means it moved up. Null without both. */
  delta: number | null;
  /** Cited answers the average is over. */
  answers: number;
}

export interface CitationPositionSummary extends CitationPositionFigure {
  /** Per platform, those with a cited answer in either period, best first. */
  platforms: (CitationPositionFigure & { platform: string })[];
}

const round1 = (n: number) => Math.round(n * 10) / 10;

const num = (v: unknown) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};

/** The function's jsonb as rows; anything else (a null for no access) is none. */
export function readCitationPositionRows(data: unknown): CitationPositionRow[] {
  if (!Array.isArray(data)) return [];
  return data
    .filter(
      (r): r is Record<string, unknown> =>
        !!r && typeof r === 'object' && typeof (r as { platform?: unknown }).platform === 'string',
    )
    .map((r) => ({
      promptId: typeof r.prompt_id === 'string' ? r.prompt_id : null,
      platform: r.platform as string,
      answers: num(r.answers),
      positionSum: num(r.position_sum),
      prevAnswers: num(r.prev_answers),
      prevPositionSum: num(r.prev_position_sum),
    }));
}

function figure(rows: CitationPositionRow[]): CitationPositionFigure {
  let answers = 0;
  let sum = 0;
  let prevAnswers = 0;
  let prevSum = 0;
  for (const r of rows) {
    answers += r.answers;
    sum += r.positionSum;
    prevAnswers += r.prevAnswers;
    prevSum += r.prevPositionSum;
  }
  // Averaged from the sums, so a platform with many cited answers weighs more.
  const avg = answers > 0 ? round1(sum / answers) : null;
  const previous = prevAnswers > 0 ? round1(prevSum / prevAnswers) : null;
  return {
    avg,
    previous,
    delta: avg !== null && previous !== null ? round1(previous - avg) : null,
    answers,
  };
}

/**
 * The figure over the rows, and per platform. `platforms`, when given, keeps
 * only those (the plan's, as Positions counts them); the rest are ignored.
 */
export function summarizeCitationPositions(
  rows: CitationPositionRow[],
  platforms?: ReadonlySet<string> | null,
): CitationPositionSummary {
  const kept = platforms ? rows.filter((r) => platforms.has(r.platform)) : rows;
  const byPlatform = new Map<string, CitationPositionRow[]>();
  for (const r of kept) {
    const list = byPlatform.get(r.platform);
    if (list) list.push(r);
    else byPlatform.set(r.platform, [r]);
  }
  const perPlatform = [...byPlatform.entries()]
    .map(([platform, list]) => ({ platform, ...figure(list) }))
    .sort(
      (a, b) =>
        (a.avg ?? Number.POSITIVE_INFINITY) - (b.avg ?? Number.POSITIVE_INFINITY) ||
        a.platform.localeCompare(b.platform),
    );
  return { ...figure(kept), platforms: perPlatform };
}

/** Each prompt's summary, from rows read by prompt. */
export function citationPositionsByPrompt(
  rows: CitationPositionRow[],
  platforms?: ReadonlySet<string> | null,
): Record<string, CitationPositionSummary> {
  const byPrompt = new Map<string, CitationPositionRow[]>();
  for (const r of rows) {
    if (!r.promptId) continue;
    const list = byPrompt.get(r.promptId);
    if (list) list.push(r);
    else byPrompt.set(r.promptId, [r]);
  }
  const out: Record<string, CitationPositionSummary> = {};
  for (const [id, list] of byPrompt) {
    const summary = summarizeCitationPositions(list, platforms);
    if (summary.answers > 0 || summary.previous !== null) out[id] = summary;
  }
  return out;
}
