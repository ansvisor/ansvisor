import { describe, expect, it } from 'vitest';
import type { PromptsPageData } from '@/lib/actions/prompt';
import type { PromptVisibilitySummary } from '@/lib/actions/tracking';
import type { PromptPositionCell } from '@/lib/prompt-position-summary';
import type { Prompt } from '@/types';
import {
  buildPromptRosterSummary,
  buildPromptTablePage,
  type PromptTableQuery,
} from './prompt-table-page';

const NOW = Date.parse('2026-12-17T12:00:00Z');

function prompt(i: number, over: Partial<Prompt> = {}): Prompt {
  return {
    id: `p${i}`,
    promptSetId: 's',
    text: `prompt ${i}`,
    platforms: [],
    regions: [],
    models: [],
    tags: i % 2 === 0 ? ['even'] : [],
    isActive: true,
    workStatus: null,
    targetUrlCount: 0,
    citedUrlCount: 0,
    createdAt: '2026-11-01T00:00:00Z',
    ...over,
  };
}

const prompts = Array.from({ length: 250 }, (_, i) => prompt(i));
const visibility: Record<string, PromptVisibilitySummary> = Object.fromEntries(
  prompts.map((p, i) => [p.id, { score: i } as unknown as PromptVisibilitySummary]),
);
const positions: Record<string, PromptPositionCell> = Object.fromEntries(
  prompts.map((p, i) => [
    p.id,
    {
      avg: null,
      delta: null,
      dots: [],
      performance: i < 10 ? 'late' : 'good',
    } as PromptPositionCell,
  ]),
);

const data = {
  promptSets: [{ id: 's', brandId: 'b', name: 'set', prompts, createdAt: '', updatedAt: '' }],
  visibility,
  positions,
  volumes: [],
  quota: null,
  volumesDegraded: false,
  visibilityDegraded: false,
  improving: {},
} as unknown as PromptsPageData;

const query: PromptTableQuery = {
  page: 0,
  pageSize: 100,
  search: '',
  status: 'all',
  work: 'all',
  tags: [],
  tagMatch: 'all',
  stage: 'all',
  performance: 'all',
  sort: null,
  dir: 'desc',
  board: false,
};

describe('buildPromptTablePage', () => {
  it('answers one page in the table’s order, with the figures of its rows only', () => {
    const page = buildPromptTablePage(data, query, NOW);
    expect(page.total).toBe(250);
    expect(page.rows).toHaveLength(100);
    expect(page.rows[0].id).toBe('p249');
    expect(Object.keys(page.visibility)).toHaveLength(100);
    expect(Object.keys(page.positions)).toEqual(page.rows.map((p) => p.id));
    expect(page.promptCount).toBe(250);
  });

  it('pages on, and keeps a page past the end on the last one', () => {
    expect(buildPromptTablePage(data, { ...query, page: 2 }, NOW).rows.map((p) => p.id)).toEqual([
      'p49',
      ...Array.from({ length: 49 }, (_, i) => `p${48 - i}`),
    ]);
    const past = buildPromptTablePage(data, { ...query, page: 9 }, NOW);
    expect(past.page).toBe(2);
    expect(past.rows).toHaveLength(50);
  });

  it('searches and filters before paging, and counts the menus from every row', () => {
    const page = buildPromptTablePage(
      data,
      { ...query, tags: ['even'], performance: 'late', pageSize: 50 },
      NOW,
    );
    expect(page.total).toBe(5);
    expect(page.rows.every((p) => p.tags.includes('even'))).toBe(true);
    expect(page.performanceCounts).toEqual({
      all: 125,
      best: 0,
      good: 120,
      late: 5,
      missing: 0,
      lost: 0,
      won: 0,
      unsteady: 0,
    });
    expect(page.statusCounts.all).toBe(250);
    expect(page.tagOptions).toEqual(['even']);
  });

  it('keeps the lost or won prompts for Lost and Won, and counts them', () => {
    const moves = { lost: new Set(['p1', 'p2', 'p3']), won: new Set(['p4']) };
    const page = buildPromptTablePage(data, { ...query, performance: 'lost' }, NOW, moves);
    expect(page.total).toBe(3);
    expect(page.rows.map((p) => p.id).sort()).toEqual(['p1', 'p2', 'p3']);
    expect(page.performanceCounts).toMatchObject({ lost: 3, won: 1 });
    expect(buildPromptTablePage(data, { ...query, performance: 'won' }, NOW).total).toBe(0);
  });

  it('filters the prompts named only sometimes, and sends their platforms with the page', () => {
    const on = (platform: string) => ({ platform, answers: 30, named: 12, answers7: 7, named7: 2 });
    const unsteady = { p1: [on('gemini')], p2: [on('chatgpt'), on('gemini')] };
    const page = buildPromptTablePage(
      { ...data, unsteady },
      { ...query, performance: 'unsteady' },
      NOW,
    );
    expect(page.rows.map((p) => p.id).sort()).toEqual(['p1', 'p2']);
    expect(page.performanceCounts.unsteady).toBe(2);
    expect(page.unsteady).toEqual(unsteady);
    const unread = buildPromptTablePage({ ...data, unsteady: null }, query, NOW);
    expect(unread.unsteady).toBeNull();
    expect(unread.performanceCounts.unsteady).toBe(0);
  });

  it("keeps the platform's prompts, and counts each platform out of the search and Status", () => {
    const tracked = prompts.map((p, i) =>
      i < 3
        ? { ...p, platforms: ['chatgpt-web', 'gemini-web'] }
        : { ...p, platforms: ['grok-web'] },
    );
    const onPlatforms = {
      ...data,
      promptSets: [{ ...data.promptSets[0], prompts: tracked }],
    } as PromptsPageData;
    const page = buildPromptTablePage(onPlatforms, { ...query, platform: 'gemini-web' }, NOW);
    expect(page.total).toBe(3);
    expect(page.rows.map((p) => p.id).sort()).toEqual(['p0', 'p1', 'p2']);
    // The Performance counts are the platform's rows'.
    expect(page.performanceCounts.all).toBe(3);
    expect(page.platformCounts).toEqual({ 'chatgpt-web': 3, 'gemini-web': 3, 'grok-web': 247 });
    // Only the platforms the plan includes are counted, when they're known.
    expect(
      buildPromptTablePage(onPlatforms, query, NOW, null, ['gemini-web']).platformCounts,
    ).toEqual({ 'gemini-web': 3 });
  });

  it('sorts by the column asked for', () => {
    const page = buildPromptTablePage(data, { ...query, sort: 'visibility', dir: 'asc' }, NOW);
    expect(page.rows[0].id).toBe('p0');
  });

  it('answers an empty roster as one empty page', () => {
    const empty = { ...data, promptSets: [] } as PromptsPageData;
    const page = buildPromptTablePage(empty, query, NOW);
    expect(page).toMatchObject({ rows: [], total: 0, page: 0 });
  });
});

describe('buildPromptRosterSummary', () => {
  it('counts every prompt and names the few the banners need', () => {
    const withWaiting = {
      ...data,
      promptSets: [
        {
          id: 's',
          prompts: [
            ...prompts.slice(0, 3),
            prompt(900, {
              isActive: false,
              waitingSince: '2026-12-10T00:00:00Z',
            } as Partial<Prompt>),
            prompt(901, { createdAt: '2026-12-17T08:00:00Z' }),
          ],
        },
      ],
    } as unknown as PromptsPageData;
    const summary = buildPromptRosterSummary(withWaiting, NOW);
    expect(summary.promptCount).toBe(5);
    expect(summary.notable.map((p) => p.id).sort()).toEqual(['p900', 'p901']);
  });

  it('names the most asked prompt the brand never shows up in', () => {
    const vis = {
      p0: { runs: 5, visibleRuns: 0 },
      p1: { runs: 9, visibleRuns: 0 },
      p2: { runs: 20, visibleRuns: 3 },
    } as unknown as PromptsPageData['visibility'];
    const summary = buildPromptRosterSummary({ ...data, visibility: vis }, NOW);
    expect(summary.unseen).toEqual({ id: 'p1', text: 'prompt 1' });
  });
});

describe('the Source column and filter (00751)', () => {
  const origins = Object.fromEntries(
    prompts.map((p, i) => [p.id, { source: i < 3 ? ('gsc' as const) : ('manual' as const) }]),
  );

  it('says nothing of the sources until they are asked for', () => {
    const page = buildPromptTablePage(data, query, NOW, null, null, origins);
    expect('origins' in page).toBe(false);
    expect('sourceCounts' in page).toBe(false);
  });

  it("gives its rows' sources and every source's count, whichever is picked", () => {
    const asked = { ...query, pageSize: 50, sources: true };
    const all = buildPromptTablePage(data, asked, NOW, null, null, origins);
    expect(Object.keys(all.origins!)).toHaveLength(50);
    expect(all.sourceCounts).toEqual({ gsc: 3, manual: 247 });
    const picked = buildPromptTablePage(
      data,
      { ...asked, source: 'gsc' },
      NOW,
      null,
      null,
      origins,
    );
    expect(picked.rows.map((p) => p.id).sort()).toEqual(['p0', 'p1', 'p2']);
    expect(picked.total).toBe(3);
    expect(picked.sourceCounts).toEqual({ gsc: 3, manual: 247 });
  });

  it('answers null for both when the sources could not be read', () => {
    const page = buildPromptTablePage(data, { ...query, sources: true }, NOW);
    expect(page.origins).toBeNull();
    expect(page.sourceCounts).toBeNull();
    expect(page.total).toBe(250);
  });
});
