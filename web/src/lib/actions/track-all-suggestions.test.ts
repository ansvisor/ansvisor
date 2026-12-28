import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * trackAllSuggestions: Prompt Suggestions' Track All in one call, written by
 * the bulk import's locked write, on the platforms picked in the dialog.
 */

const importRows = vi.hoisted(() => vi.fn());
const marked = vi.hoisted(() => [] as { id: string; values: Record<string, unknown> }[]);
const sourced = vi.hoisted(() => [] as { id: string; values: Record<string, unknown> }[]);
const deletedTopics = vi.hoisted(() => [] as string[][]);
const state = vi.hoisted(() => ({
  open: new Set<string>(),
  newest: { platforms: ['chatgpt-web', 'google-aimode', 'copilot-web'], models: [] as string[] },
  catalog: {} as Record<string, unknown>,
}));

vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('@/config/api', () => ({ API_BASE_URL: 'http://server' }));
const { analyzeNewPrompts } = vi.hoisted(() => ({ analyzeNewPrompts: vi.fn() }));
vi.mock('@/lib/actions/tracking', () => ({ analyzeNewPrompts }));
vi.mock('@/lib/subscription-guard', () => ({ assertWritable: vi.fn(async () => {}) }));
vi.mock('@/lib/activity-log/record', () => ({
  recordPromptChange: vi.fn(async () => {}),
  sessionActorId: vi.fn(async () => 'u1'),
}));
vi.mock('@/lib/prompt-writes', () => ({
  ensurePromptSet: vi.fn(async () => ({ id: 'ps1' })),
  getBrandContext: vi.fn(async () => ({ organizationId: 'o1', region: 'TR' })),
  importPromptRowsWith: importRows,
  planPromptEngines: vi.fn(() => ({ platforms: ['chatgpt-web', 'gemini-web'], models: [] })),
}));
vi.mock('@/lib/guards/plan-guard', () => ({ getOrgPlan: vi.fn(async () => ({})) }));
vi.mock('@/lib/topics/suggested-topics', () => ({
  readBrandTopics: vi.fn(async () => ({ byName: new Map(), byId: new Map() })),
  topicForSuggestion: vi.fn(async () => ({
    category: 'GEO tools',
    topicId: 'topic-1',
    madeTopicId: null,
  })),
  linkSuggestionsToTopic: vi.fn(async () => {}),
}));

vi.mock('@/lib/supabase/server', () => ({
  createClient: vi.fn(async () => ({
    from: (table: string) => {
      let ids: string[] = [];
      let update: Record<string, unknown> | null = null;
      let deleting = false;
      const chain = {
        select: () => chain,
        in: (col: string, val: string[]) => {
          if (deleting) deletedTopics.push(val);
          else ids = val;
          return chain;
        },
        eq: (col: string, val: string) => {
          if (update && col === 'id') {
            (table === 'prompts' ? sourced : marked).push({ id: val, values: update });
          }
          return chain;
        },
        order: () => chain,
        limit: () => chain,
        update: (values: Record<string, unknown>) => {
          update = values;
          return chain;
        },
        delete: () => {
          deleting = true;
          return chain;
        },
        maybeSingle: async () => ({
          data: table === 'prompt_sets' ? { id: 'ps1' } : state.newest,
          error: null,
        }),
        then: (resolve: (r: unknown) => void) =>
          resolve(
            table === 'prompt_suggestions' && !update
              ? {
                  data: ids
                    .filter((id) => state.open.has(id))
                    .map((id) => ({
                      id,
                      brand_id: 'b1',
                      suggested_text: `prompt ${id}`,
                      topic_id: null,
                      topic_name: 'GEO tools',
                      source: state.catalog[id] ? 'catalog' : 'llm',
                      source_data: state.catalog[id] ?? null,
                      generated_at: '2026-12-23T08:00:00+00:00',
                      funnel_stage: null,
                    })),
                  error: null,
                }
              : { error: null },
          ),
      };
      return chain;
    },
  })),
}));

import { trackAllSuggestions } from './prompt-suggestions';

const ids = (n: number) => Array.from({ length: n }, (_, i) => `s${i + 1}`);

beforeEach(() => {
  vi.clearAllMocks();
  marked.length = 0;
  sourced.length = 0;
  deletedTopics.length = 0;
  state.open = new Set(ids(300));
  state.catalog = {};
  importRows.mockImplementation(async (_s: unknown, _b: string, rows: { idx: number }[]) => ({
    imported: rows.map((r) => ({ idx: r.idx, id: `p${r.idx + 1}`, waiting: false })),
    duplicates: 0,
  }));
});

describe('trackAllSuggestions', () => {
  it('writes a long list in one import, on the platforms picked, and marks each added', async () => {
    const result = await trackAllSuggestions(ids(300), {
      platforms: ['chatgpt-web'],
      models: [],
    });
    expect(importRows).toHaveBeenCalledOnce();
    const rows = importRows.mock.calls[0][2];
    expect(rows).toHaveLength(300);
    expect(rows[0]).toMatchObject({
      text: 'prompt s1',
      topic: 'GEO tools',
      topicId: 'topic-1',
      platforms: ['chatgpt-web'],
      models: [],
      regions: ['TR'],
    });
    expect(result.trackedIds).toEqual(ids(300));
    expect(marked).toHaveLength(300);
    expect(marked[0]).toMatchObject({
      id: 's1',
      values: { status: 'added', added_prompt_id: 'p1' },
    });
  });

  it("tracks on every platform the plan includes when none are picked, never a prompt's", async () => {
    await trackAllSuggestions(ids(2));
    expect(importRows.mock.calls[0][2][0].platforms).toEqual(['chatgpt-web', 'gemini-web']);
  });

  it('asks the tracked ones right away with start, and none without it', async () => {
    analyzeNewPrompts.mockResolvedValue({ started: true });
    expect((await trackAllSuggestions(ids(3))).analysisStarted).toBeUndefined();
    expect(analyzeNewPrompts).not.toHaveBeenCalled();

    importRows.mockImplementationOnce(async (_s: unknown, _b: string, rows: { idx: number }[]) => ({
      imported: rows.map((r) => ({ idx: r.idx, id: `p${r.idx + 1}`, waiting: r.idx === 2 })),
      duplicates: 0,
    }));
    const result = await trackAllSuggestions(ids(3), { start: true });
    expect(result.analysisStarted).toBe(true);
    expect(analyzeNewPrompts).toHaveBeenCalledExactlyOnceWith(expect.any(String), ['p1', 'p2']);
  });

  it('refuses an empty pick and more than a full list', async () => {
    expect(await trackAllSuggestions(ids(2), { platforms: [], models: [] })).toMatchObject({
      code: 'no_platform',
    });
    expect((await trackAllSuggestions(ids(501))).error).toBe('Pick between 1 and 500 suggestions.');
    expect(importRows).not.toHaveBeenCalled();
  });

  it('keeps a suggestion the brand already tracks, and lists the waiting ones', async () => {
    importRows.mockResolvedValueOnce({
      imported: [
        { idx: 0, id: 'p1', waiting: false },
        { idx: 2, id: 'p3', waiting: true },
      ],
      duplicates: 1,
    });
    const result = await trackAllSuggestions(ids(3), { platforms: ['chatgpt-web'] });
    expect(result).toEqual({
      trackedIds: ['s1', 's3'],
      waitingIds: ['s3'],
      skippedIds: [],
      duplicateIds: ['s2'],
    });
    expect(marked.map((m) => m.id)).toEqual(['s1', 's3']);
  });

  it('skips suggestions handled elsewhere and keeps a catalog source', async () => {
    state.open = new Set(['s1', 's2']);
    state.catalog = {
      s2: { kind: 'category', category: 'Tents', categoryId: 'c1' },
    };
    const result = await trackAllSuggestions(ids(3), { platforms: ['chatgpt-web'] });
    expect(result.skippedIds).toEqual(['s3']);
    expect(result.trackedIds).toEqual(['s1', 's2']);
    expect(sourced.map((s) => s.id)).toEqual(['p2']);
    // Both go in with their source, for Tracked Prompts' Source column (00751).
    expect(importRows.mock.calls[0][2].map((r: { addedFrom?: unknown }) => !!r.addedFrom)).toEqual([
      true,
      true,
    ]);
  });

  it('passes on a brand without topics', async () => {
    importRows.mockResolvedValueOnce({ error: 'Add a topic first.', code: 'no_topics' });
    const result = await trackAllSuggestions(ids(2), { platforms: ['chatgpt-web'] });
    expect(result).toMatchObject({ trackedIds: [], code: 'no_topics' });
    expect(marked).toHaveLength(0);
  });
});
