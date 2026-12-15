import { describe, expect, it } from 'vitest';
import fixture from './__fixtures__/prompt-summaries-30d.json';
import { buildPositionCell } from './prompt-position-summary';
import {
  LIVE_SUMMARY_PROMPTS,
  positionRowsFromSummaries,
  promptsAddedSince,
  visibilityFigures,
  visibilityRowsFromSummaries,
  type PromptSummaryRow,
  type VisibilitySummaryRow,
} from './prompt-summaries';

/**
 * The fixture is one Postgres run of 00630 against the live reads, on a
 * brand with 50 prompts, five engines (shopping among them), two locations
 * and repeated answers over 65 days: for three prompts, the rows
 * refresh_prompt_summaries_30d stored, and over the same windows what
 * prompt_visibility_summaries and prompt_position_summaries_json (00434)
 * return. The stored rows, read here, must give the live reads' numbers.
 */

const stored = fixture.stored as PromptSummaryRow[];
const live = fixture.visibility as VisibilitySummaryRow[];

interface PositionJson {
  prompt_id: string;
  platform: string;
  runs: number;
  mention_answers: number;
  position_sum: number;
  position_count: number;
  entity_sum: number;
  entity_count: number;
}

const close = (a: number | null, b: number | null) =>
  a === null || b === null ? expect(a).toBe(b) : expect(a).toBeCloseTo(b, 9);

describe('visibilityRowsFromSummaries', () => {
  it("sums the engines into prompt_visibility_summaries' rows", () => {
    const rows = visibilityRowsFromSummaries(stored).sort((a, b) =>
      a.prompt_id.localeCompare(b.prompt_id),
    );
    expect(rows.map((r) => r.prompt_id)).toEqual(live.map((r) => r.prompt_id));
    rows.forEach((row, i) => {
      const want = live[i];
      for (const key of [
        'runs',
        'visible_runs',
        'mention_answers',
        'citation_answers',
        'total_mentions',
        'total_citations',
      ] as const) {
        expect(row[key], key).toBe(want[key]);
      }
      close(row.avg_visibility, want.avg_visibility);
      close(row.avg_visibility_visible, want.avg_visibility_visible);
      close(row.position_factor, want.position_factor);
      expect(Date.parse(row.last_run_at)).toBe(Date.parse(want.last_run_at));
    });
  });

  it('gives the table the same figures, score included', () => {
    const rows = visibilityRowsFromSummaries(stored);
    for (const want of live) {
      const got = visibilityFigures(rows.find((r) => r.prompt_id === want.prompt_id)!);
      const expected = visibilityFigures(want);
      expect(got.score).toBe(expected.score);
      expect(got.visibilityRate).toBe(expected.visibilityRate);
      expect(got.runs).toBe(expected.runs);
    }
  });

  it('leaves out a prompt with no answers in the 30 days, as the live read does', () => {
    const onlyBefore = { ...stored[0], prompt_id: 'x', runs: 0, prev_runs: 4 };
    expect(visibilityRowsFromSummaries([onlyBefore])).toEqual([]);
  });
});

describe('positionRowsFromSummaries', () => {
  const asJson = (rows: Map<string, { platform: string }[]>) =>
    [...rows.entries()].flatMap(([id, list]) => list.map((r) => ({ prompt_id: id, ...r })));

  it("gives prompt_position_summaries_json's sums for the 30 days", () => {
    const { current } = positionRowsFromSummaries(stored);
    const want = (fixture.positions as PositionJson[]).map((r) => ({
      prompt_id: r.prompt_id,
      platform: r.platform,
      runs: r.runs,
      mentionAnswers: r.mention_answers,
      positionSum: r.position_sum,
      positionCount: r.position_count,
      entitySum: r.entity_sum,
      entityCount: r.entity_count,
    }));
    const sort = (list: { prompt_id: string; platform: string }[]) =>
      list.sort((a, b) => (a.prompt_id + a.platform).localeCompare(b.prompt_id + b.platform));
    expect(sort(asJson(current))).toEqual(sort(want));
  });

  it('gives the same Positions cell, trend included', () => {
    const { current, previous } = positionRowsFromSummaries(stored);
    const toRows = (list: PositionJson[], id: string) =>
      list
        .filter((r) => r.prompt_id === id)
        .map((r) => ({
          platform: r.platform,
          runs: r.runs,
          mentionAnswers: r.mention_answers,
          positionSum: r.position_sum,
          positionCount: r.position_count,
          entitySum: r.entity_sum,
          entityCount: r.entity_count,
        }));
    const platforms = ['chatgpt', 'claude', 'perplexity', 'gemini'].map((id) => ({
      id,
      label: id,
    }));
    for (const { prompt_id: id } of live) {
      const want = buildPositionCell(
        toRows(fixture.positions as PositionJson[], id),
        toRows(fixture.previous as PositionJson[], id),
        platforms,
      );
      const got = buildPositionCell(current.get(id) ?? [], previous.get(id) ?? [], platforms);
      expect(got).toEqual(want);
      expect(got.delta).not.toBeNull();
    }
  });
});

describe('promptsAddedSince', () => {
  const at = '2026-12-15T04:00:00Z';

  it('lists the prompts added after the rows were stored', () => {
    expect(
      promptsAddedSince(
        [
          { id: 'old', createdAt: '2026-12-01T00:00:00Z' },
          { id: 'new', createdAt: '2026-12-15T09:00:00Z' },
        ],
        at,
      ),
    ).toEqual(['new']);
  });

  it('says null past what one live read takes, so the page reads every answer', () => {
    const many = Array.from({ length: LIVE_SUMMARY_PROMPTS + 1 }, (_, i) => ({
      id: `p${i}`,
      createdAt: '2026-12-15T09:00:00Z',
    }));
    expect(promptsAddedSince(many, at)).toBeNull();
    expect(promptsAddedSince(many.slice(1), at)).toHaveLength(LIVE_SUMMARY_PROMPTS);
  });
});
