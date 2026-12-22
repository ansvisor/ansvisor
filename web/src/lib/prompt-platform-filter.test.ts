import { describe, expect, it } from 'vitest';
import {
  PLATFORM_FILTER_IDS,
  countPlatforms,
  includedPlatformsOf,
  platformFigures,
  platformFilterOf,
  platformOptions,
  platformPrompts,
  type PlatformFigureRows,
} from './prompt-platform-filter';
import { buildPositionCell, type PlatformPositionRow } from './prompt-position-summary';
import {
  visibilityFigures,
  visibilityRowsFromSummaries,
  type PromptSummaryRow,
} from './prompt-summaries';

/** One prompt and platform's stored sums. */
const sums = (
  promptId: string,
  platform: string,
  over: Partial<PromptSummaryRow> = {},
): PromptSummaryRow => ({
  prompt_id: promptId,
  platform,
  runs: 10,
  visible_runs: 5,
  mention_answers: 5,
  citation_answers: 2,
  sum_visibility: 400,
  sum_visibility_visible: 300,
  total_mentions: 7,
  total_citations: 3,
  sum_inv_position: 2.5,
  inv_position_count: 5,
  last_run_at: '2026-12-20T09:00:00.000Z',
  position_sum: 10,
  position_count: 5,
  entity_sum: 30,
  entity_count: 5,
  prev_runs: 10,
  prev_position_sum: 20,
  prev_position_count: 5,
  prev_mention_answers: 2,
  prev_citation_answers: 1,
  prev_sum_inv_position: 1,
  prev_inv_position_count: 2,
  prev_visibility_stored: true,
  ...over,
});

const position = (platform: string, over: Partial<PlatformPositionRow> = {}) => ({
  platform,
  runs: 10,
  mentionAnswers: 5,
  positionSum: 10,
  positionCount: 5,
  entitySum: 30,
  entityCount: 5,
  ...over,
});

describe('platformFilterOf', () => {
  it('reads a stored platform id from the link', () => {
    expect(platformFilterOf('chatgpt-web')).toBe('chatgpt-web');
    expect(platformFilterOf('copilot-web')).toBe('copilot-web');
    expect(platformFilterOf('copilot-app')).toBe('copilot-app');
  });

  it('reads none, an unknown one or an API model as every platform', () => {
    expect(platformFilterOf(null)).toBeNull();
    expect(platformFilterOf('')).toBeNull();
    expect(platformFilterOf('chatgpt')).toBeNull();
    expect(platformFilterOf('claude')).toBeNull();
    expect(platformFilterOf('nope')).toBeNull();
  });
});

describe('the options', () => {
  it('puts ChatGPT, Gemini and AI Overviews first, then the Positions order', () => {
    expect(PLATFORM_FILTER_IDS.slice(0, 3)).toEqual(['chatgpt-web', 'gemini-web', 'google-aio']);
    expect(PLATFORM_FILTER_IDS).toContain('copilot-web');
    expect(PLATFORM_FILTER_IDS).toContain('copilot-app');
    expect(new Set(PLATFORM_FILTER_IDS).size).toBe(PLATFORM_FILTER_IDS.length);
  });

  it('counts each prompt once on each platform it tracks', () => {
    expect(
      countPlatforms([
        { platforms: ['chatgpt-web', 'gemini-web'] },
        { platforms: ['gemini-web', 'gemini-web'] },
        { platforms: ['copilot-app'] },
      ]),
    ).toEqual({ 'chatgpt-web': 1, 'gemini-web': 2, 'copilot-app': 1 });
  });

  it('lists the included platforms the prompts track, the two Copilots apart', () => {
    const counts = {
      'perplexity-web': 4,
      'copilot-app': 2,
      'copilot-web': 3,
      'google-aio': 1,
      'chatgpt-web': 5,
      'grok-web': 6,
    };
    const allowed = ['chatgpt-web', 'google-aio', 'copilot-web', 'copilot-app', 'perplexity-web'];
    expect(platformOptions(counts, allowed)).toEqual([
      { id: 'chatgpt-web', label: 'ChatGPT', count: 5 },
      { id: 'google-aio', label: 'Google AI Overviews', count: 1 },
      { id: 'copilot-web', label: 'Bing AI Mode', count: 3 },
      { id: 'perplexity-web', label: 'Perplexity', count: 4 },
      { id: 'copilot-app', label: 'Microsoft Copilot', count: 2 },
    ]);
  });

  it('keeps the platform picked listed when no prompt is left on it', () => {
    expect(platformOptions({}, ['chatgpt-web'], 'gemini-web')).toEqual([
      { id: 'gemini-web', label: 'Gemini', count: 0 },
    ]);
  });

  it('reads the included platforms from the Positions dots', () => {
    const dots = (...ids: string[]) => ({ dots: ids.map((id) => ({ id })) as never });
    expect(
      includedPlatformsOf({ a: dots('chatgpt-web', 'gemini-web'), b: dots('gemini-web') }).sort(),
    ).toEqual(['chatgpt-web', 'gemini-web']);
    expect(includedPlatformsOf({})).toEqual([]);
  });

  it("keeps only the platform's prompts", () => {
    const rows = [
      { id: 'a', platforms: ['chatgpt-web'] },
      { id: 'b', platforms: ['gemini-web'] },
    ];
    expect(platformPrompts(rows, 'gemini-web').map((r) => r.id)).toEqual(['b']);
    expect(platformPrompts(rows, null)).toBe(rows);
  });
});

describe("platformFigures: one platform's columns", () => {
  const included = [
    { id: 'chatgpt-web', label: 'ChatGPT' },
    { id: 'gemini-web', label: 'Gemini' },
  ];
  const chatgpt = sums('a', 'chatgpt-web');
  const gemini = sums('a', 'gemini-web', {
    mention_answers: 1,
    citation_answers: 0,
    total_mentions: 1,
    total_citations: 0,
    position_sum: 8,
    position_count: 1,
  });
  const rows: PlatformFigureRows = {
    included,
    visibility: [chatgpt, gemini, sums('b', 'gemini-web')],
    current: {
      a: [
        position('chatgpt-web'),
        position('gemini-web', { mentionAnswers: 1, positionSum: 8, positionCount: 1 }),
      ],
      b: [position('gemini-web')],
    },
    previous: { a: [position('chatgpt-web', { positionSum: 20 })] },
  };
  const prompts = [
    { id: 'a', platforms: ['chatgpt-web', 'gemini-web'] },
    { id: 'b', platforms: ['gemini-web'] },
  ];

  it("reads Visibility, Mentions and Citations from the platform's answers only", () => {
    const { visibility } = platformFigures(rows, 'chatgpt-web', prompts);
    expect(Object.keys(visibility)).toEqual(['a']);
    expect(visibility.a).toMatchObject({ runs: 10, totalMentions: 7, totalCitations: 3 });
    // The same reading as the pooled figures, over this platform's row.
    const [own] = visibilityRowsFromSummaries([chatgpt]);
    expect(visibility.a.score).toBe(visibilityFigures(own).score);
    // Every platform pooled reads differently.
    const [pooled] = visibilityRowsFromSummaries([chatgpt, gemini]);
    expect(visibilityFigures(pooled).totalMentions).toBe(8);
    expect(visibility.a.previousScore).not.toBeUndefined();
  });

  it("builds the Positions cell and Performance from the platform's sums, with its trend", () => {
    const { positions } = platformFigures(rows, 'chatgpt-web', prompts);
    expect(positions.a).toEqual(
      buildPositionCell(
        [position('chatgpt-web')],
        [position('chatgpt-web', { positionSum: 20 })],
        [included[0]],
      ),
    );
    expect(positions.a.avg).toBe(2);
    expect(positions.a.delta).toBe(2);
    expect(positions.a.dots.map((d) => d.id)).toEqual(['chatgpt-web']);
    // The prompt not tracking ChatGPT has no cell.
    expect(positions.b).toBeUndefined();
  });

  it('recalculates the Performance place per platform', () => {
    const gem = platformFigures(rows, 'gemini-web', prompts);
    // Named in 1 of 10 Gemini answers: missing there, though fine on ChatGPT.
    expect(gem.positions.a.performance).toBe('missing');
    expect(platformFigures(rows, 'chatgpt-web', prompts).positions.a.performance).not.toBe(
      'missing',
    );
    expect(gem.visibility.b.totalMentions).toBe(7);
  });

  it('leaves Visibility out with a location picked, keeping Positions', () => {
    const { visibility, positions } = platformFigures(
      { ...rows, visibility: null },
      'chatgpt-web',
      prompts,
    );
    expect(visibility).toEqual({});
    expect(positions.a.avg).toBe(2);
  });
});
