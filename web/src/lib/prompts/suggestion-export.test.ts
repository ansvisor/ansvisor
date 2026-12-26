import { describe, expect, it, vi } from 'vitest';
import type { PromptSuggestion } from '@/lib/actions/prompt-suggestions';
import {
  SUGGESTION_EXPORT_HEADERS,
  isExpiredBusinessHubSuggestion,
  matchesSuggestionFilters,
  readAllSuggestionPages,
  suggestionExportRows,
  suggestionSourceKind,
  type SuggestionListFilters,
} from './suggestion-export';

const ALL: SuggestionListFilters = { source: 'all', stage: 'all', search: '' };

function suggestion(id: string, over: Partial<PromptSuggestion> = {}): PromptSuggestion {
  return {
    id,
    brandId: 'b1',
    suggestedText: `prompt ${id}`,
    topicName: 'GEO tools',
    topicId: null,
    reason: `reason ${id}`,
    estVolume: null,
    relevance: null,
    source: 'llm',
    sourceData: null,
    funnelStage: null,
    status: 'new',
    generatedAt: '2026-12-20T08:00:00.000Z',
    expiresAt: '2027-01-20T08:00:00.000Z',
    ...over,
  };
}

const gsc = suggestion('gsc', {
  source: 'gsc',
  sourceData: {
    query: 'geo tools',
    impressions: 120,
    clicks: 4,
    avgPosition: null,
    badge: null,
    competitionIndex: null,
  },
} as Partial<PromptSuggestion>);
const hub = suggestion('hub', {
  source: 'business_hub',
  sourceData: { topic: 'Pricing', periodEnd: null, enteredAt: '2026-12-20T08:00:00.000Z' },
} as Partial<PromptSuggestion>);
const agent = suggestion('agent', { funnelStage: 'compare', topicName: 'Rivals' });

const label = (kind: string) => `label:${kind}`;

describe('suggestionExportRows', () => {
  it('writes one row per suggestion with every column', () => {
    const rows = suggestionExportRows([agent], ALL, { sourceLabel: label });
    expect(rows).toEqual([
      {
        prompt: 'prompt agent',
        source: 'label:agents',
        topic: 'Rivals',
        funnel_stage: 'compare',
        demand: '',
        reason: 'reason agent',
        created_at: '2026-12-20T08:00:00.000Z',
        status: 'new',
      },
    ]);
    expect(Object.keys(rows[0])).toEqual([...SUGGESTION_EXPORT_HEADERS]);
  });

  it('names each source as the filter does', () => {
    expect(suggestionSourceKind(gsc)).toBe('gsc');
    expect(suggestionSourceKind(hub)).toBe('business_hub');
    expect(suggestionSourceKind(agent)).toBe('agents');
    const rows = suggestionExportRows([gsc, hub, agent], ALL, { sourceLabel: label });
    expect(rows.map((r) => r.source)).toEqual(['label:gsc', 'label:business_hub', 'label:agents']);
  });

  it('keeps only what the source filter, the stage filter and the search keep', () => {
    const list = [gsc, hub, agent];
    const sources = (filters: SuggestionListFilters) =>
      suggestionExportRows(list, filters, { sourceLabel: label }).map((r) => r.prompt);
    expect(sources({ ...ALL, source: 'data' })).toEqual(['prompt gsc']);
    expect(sources({ ...ALL, source: 'business_hub' })).toEqual(['prompt hub']);
    expect(sources({ ...ALL, source: 'agents' })).toEqual(['prompt agent']);
    expect(sources({ ...ALL, stage: 'compare' })).toEqual(['prompt agent']);
    expect(sources({ ...ALL, search: '  RIVALS ' })).toEqual(['prompt agent']);
    expect(sources({ ...ALL, search: 'nothing like it' })).toEqual([]);
  });

  it('carries a text edited in the list, and finds it by search', () => {
    const rows = suggestionExportRows(
      [agent],
      { ...ALL, search: 'rewritten' },
      { sourceLabel: label, editedTexts: { agent: 'rewritten prompt' } },
    );
    expect(rows.map((r) => r.prompt)).toEqual(['rewritten prompt']);
  });

  // A source other than Ansvisor Agents: its demand is shown.
  const fromImport = (id: string, over: Partial<PromptSuggestion> = {}) =>
    suggestion(id, { source: 'business_hub', ...over });

  it('gives demand as a level among all open suggestions, never a number', () => {
    const list = [
      fromImport('a', { estVolume: 900 }),
      fromImport('b', { estVolume: 500, funnelStage: 'learn' }),
      fromImport('c', { estVolume: 100 }),
      fromImport('d', { estVolume: null }),
    ];
    const rows = suggestionExportRows(list, ALL, { sourceLabel: label });
    expect(rows.map((r) => r.demand)).toEqual(['high', 'medium', 'low', '']);
    expect(rows.some((r) => Object.values(r).includes('900'))).toBe(false);
    // A filter doesn't move a level: b stays Medium on its own.
    const learn = suggestionExportRows(list, { ...ALL, stage: 'learn' }, { sourceLabel: label });
    expect(learn.map((r) => r.demand)).toEqual(['medium']);
  });

  it('leaves demand empty for those Ansvisor Agents wrote, and ranks the others without them', () => {
    const list = [
      suggestion('agent-high', { estVolume: 5000 }),
      fromImport('a', { estVolume: 900 }),
      fromImport('b', { estVolume: 500 }),
      fromImport('c', { estVolume: 100 }),
    ];
    const rows = suggestionExportRows(list, ALL, { sourceLabel: label });
    expect(rows.map((r) => [r.source, r.demand])).toEqual([
      ['label:agents', ''],
      ['label:business_hub', 'high'],
      ['label:business_hub', 'medium'],
      ['label:business_hub', 'low'],
    ]);
  });
});

describe('matchesSuggestionFilters', () => {
  it('keeps everything with no filter', () => {
    expect([gsc, hub, agent].every((s) => matchesSuggestionFilters(s, ALL))).toBe(true);
  });
});

describe('readAllSuggestionPages', () => {
  const pages = (total: number) =>
    vi.fn(async (from: number, to: number) => ({
      data: Array.from({ length: Math.max(0, Math.min(to, total - 1) - from + 1) }, (_, i) => ({
        n: from + i,
      })),
      error: null,
    }));

  it('reads past the 1000 rows one read returns', async () => {
    const read = pages(2005);
    const rows = await readAllSuggestionPages(read);
    expect(rows).toHaveLength(2005);
    expect(rows[2004]).toEqual({ n: 2004 });
    expect(read.mock.calls).toEqual([
      [0, 999],
      [1000, 1999],
      [2000, 2999],
    ]);
  });

  it('stops after an empty page when the rows fill the last page exactly', async () => {
    const read = pages(2000);
    expect(await readAllSuggestionPages(read)).toHaveLength(2000);
    expect(read).toHaveBeenCalledTimes(3);
  });

  it('reads once for a short list', async () => {
    const read = pages(12);
    expect(await readAllSuggestionPages(read)).toHaveLength(12);
    expect(read).toHaveBeenCalledTimes(1);
  });

  it('stops at the most it reads', async () => {
    const read = pages(10_000);
    expect(await readAllSuggestionPages(read, 1000, 3000)).toHaveLength(3000);
    expect(read).toHaveBeenCalledTimes(3);
  });

  it('throws when a read fails', async () => {
    const read = vi.fn(async () => ({ data: null, error: { message: 'boom' } }));
    await expect(readAllSuggestionPages(read)).rejects.toThrow('boom');
  });
});

describe('isExpiredBusinessHubSuggestion', () => {
  const now = Date.parse('2026-12-24T00:00:00.000Z');
  it('leaves out a Business Hub suggestion past its 30 days only', () => {
    expect(
      isExpiredBusinessHubSuggestion(
        { source: 'business_hub', expires_at: '2026-12-01T00:00:00.000Z' },
        now,
      ),
    ).toBe(true);
    expect(
      isExpiredBusinessHubSuggestion(
        { source: 'business_hub', expires_at: '2027-01-01T00:00:00.000Z' },
        now,
      ),
    ).toBe(false);
    expect(
      isExpiredBusinessHubSuggestion(
        { source: 'llm', expires_at: '2026-12-01T00:00:00.000Z' },
        now,
      ),
    ).toBe(false);
  });
});

describe('ChatGPT fan-out suggestions in the list and the export', () => {
  const fanout = suggestion('fanout', {
    source: 'fanout',
    estVolume: null,
    reason: null,
    sourceData: { query: 'prompt fanout', answers: 4, prompts: 1, examplePrompt: null },
  });
  it('has a filter of its own, apart from the agents', () => {
    expect(suggestionSourceKind(fanout)).toBe('fanout');
    expect(matchesSuggestionFilters(fanout, { ...ALL, source: 'fanout' })).toBe(true);
    expect(matchesSuggestionFilters(fanout, { ...ALL, source: 'agents' })).toBe(false);
    expect(matchesSuggestionFilters(fanout, { ...ALL, source: 'chatgpt' })).toBe(false);
  });
  it('leaves its demand empty: no figure came with it', () => {
    const [row] = suggestionExportRows([fanout], ALL, { sourceLabel: (k) => k });
    expect(row.source).toBe('fanout');
    expect(row.demand).toBe('');
  });
});

describe('a suggestion from a visibility gap', () => {
  const gap = suggestion('gap', {
    source: 'gap',
    estVolume: 900,
    sourceData: {
      promptId: 'p1',
      gapPrompt: 'Best running shoes',
      answers: 6,
      brandAnswers: 0,
      rivalAnswers: 5,
      rivals: ['Rival One'],
      rising: null,
    },
  });

  it('has a filter of its own and no demand, its figure being a guess', () => {
    expect(matchesSuggestionFilters(gap, { ...ALL, source: 'gap' })).toBe(true);
    expect(matchesSuggestionFilters(gap, { ...ALL, source: 'agents' })).toBe(false);
    const [row] = suggestionExportRows([gap], ALL, { sourceLabel: (k) => k });
    expect(row).toMatchObject({ source: 'gap', demand: '' });
  });
});
