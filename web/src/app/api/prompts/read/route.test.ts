import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * POST /api/prompts/read: Tracked Prompts' table read and its volumes read,
 * by name, run with the member's session; a route so the table's read runs
 * alongside the page's server actions instead of behind them.
 */

const BRAND = '33333333-3333-3333-3333-333333333333';
let user: { id: string } | null;

const client = vi.hoisted(() => ({
  auth: { getUser: async () => ({ data: { user } }) },
  rpc: vi.fn(),
}));
vi.mock('@/lib/supabase/server', () => ({ createClient: async () => client }));
const reads = vi.hoisted(() => ({
  getPromptsPageData: vi.fn(),
  getPromptVolumes: vi.fn(),
  getVolumeAnalysisStatus: vi.fn(),
  getPromptMoves: vi.fn(),
  getRivalLeads: vi.fn(),
  getPromptPlatformFigures: vi.fn(),
}));
vi.mock('@/lib/actions/prompt', () => ({
  getPromptsPageData: reads.getPromptsPageData,
  getPromptPlatformFigures: reads.getPromptPlatformFigures,
}));
vi.mock('@/lib/actions/volumes', () => ({
  getPromptVolumes: reads.getPromptVolumes,
  getVolumeAnalysisStatus: reads.getVolumeAnalysisStatus,
}));

vi.mock('@/lib/actions/lost-prompts', () => ({
  getPromptMoves: reads.getPromptMoves,
  getRivalLeads: reads.getRivalLeads,
}));

const { POST } = await import('./route');

const post = (body: unknown) =>
  POST(
    new Request('http://localhost/api/prompts/read', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  );

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, 'info').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation(() => {});
  user = { id: 'u1' };
  reads.getPromptMoves.mockResolvedValue({
    period: 'day',
    lost: [],
    won: [],
    wonUnavailable: false,
  });
});

describe('POST /api/prompts/read', () => {
  it("runs the table's read with the page's options, a left-out one as undefined", async () => {
    reads.getPromptsPageData.mockResolvedValue({ promptSets: [] });
    const res = await post({
      read: 'pageData',
      args: [
        BRAND,
        { days: 1, from: null, region: 'US', first: true, withoutAnswers: false, volumes: false },
      ],
    });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ data: { promptSets: [] } });
    expect(reads.getPromptsPageData).toHaveBeenCalledWith(BRAND, {
      days: 1,
      from: undefined,
      to: undefined,
      region: 'US',
      first: true,
      withoutAnswers: false,
      volumes: false,
    });
  });

  it("reads the volumes with the analysis's status, beside each other", async () => {
    reads.getPromptVolumes.mockResolvedValue({ volumes: [], quota: null });
    reads.getVolumeAnalysisStatus.mockResolvedValue({
      running: true,
      total: 3,
      analyzed: 1,
      done: 1,
    });
    const res = await post({ read: 'volumes', args: [BRAND] });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      data: {
        volumes: [],
        quota: null,
        status: { running: true, total: 3, analyzed: 1, done: 1 },
      },
    });
    expect(reads.getPromptVolumes).toHaveBeenCalledWith(BRAND);
    expect(reads.getVolumeAnalysisStatus).toHaveBeenCalledWith(BRAND);
  });

  it("keeps the volumes when the status can't be read, and fails when the volumes can't", async () => {
    reads.getPromptVolumes.mockResolvedValue({ volumes: [], quota: null });
    reads.getVolumeAnalysisStatus.mockRejectedValue(new Error('timeout'));
    const res = await post({ read: 'volumes', args: [BRAND] });
    expect(await res.json()).toEqual({
      data: { volumes: [], quota: null, status: null },
    });

    reads.getPromptVolumes.mockRejectedValue(new Error('Server error: 429'));
    expect((await post({ read: 'volumes', args: [BRAND] })).status).toBe(500);
  });

  it('refuses a signed-out caller, and reads nothing', async () => {
    user = null;
    const res = await post({ read: 'pageData', args: [BRAND] });
    expect(res.status).toBe(401);
    expect(reads.getPromptsPageData).not.toHaveBeenCalled();
  });

  it('reads the lost and won prompts for a period, and refuses an unknown one', async () => {
    const res = await post({ read: 'moves', args: [BRAND, { period: 'week', region: null }] });
    expect(res.status).toBe(200);
    expect(reads.getPromptMoves).toHaveBeenCalledWith(BRAND, { period: 'week', region: null });
    expect((await post({ read: 'moves', args: [BRAND, { period: 'year' }] })).status).toBe(400);
  });

  it('reads the prompts each competitor leads over the window, and refuses a bad date', async () => {
    user = { id: 'rl1' };
    const leads = [{ id: 'c1', name: 'Northbound', promptIds: ['p1'] }];
    reads.getRivalLeads.mockResolvedValue(leads);
    const window = { from: '2026-12-01T00:00:00.000Z', region: null, platform: 'gemini' };
    const res = await post({ read: 'rivalLeads', args: [BRAND, window] });
    expect((await res.json()).data).toEqual(leads);
    expect(reads.getRivalLeads).toHaveBeenCalledWith(BRAND, window);
    expect((await post({ read: 'rivalLeads', args: [BRAND, { from: 'x' }] })).status).toBe(400);
  });

  it("reads each prompt and platform's figures for the platform filter, with the window", async () => {
    user = { id: 'pf1' };
    reads.getPromptPlatformFigures.mockResolvedValue({
      included: [],
      visibility: [],
      current: {},
      previous: {},
    });
    const res = await post({
      read: 'platformFigures',
      args: [BRAND, { from: '2026-12-01T00:00:00.000Z', region: null }],
    });
    expect(res.status).toBe(200);
    expect(reads.getPromptPlatformFigures).toHaveBeenCalledWith(BRAND, {
      days: undefined,
      from: '2026-12-01T00:00:00.000Z',
      to: undefined,
      region: undefined,
    });
    expect(
      (await post({ read: 'platformFigures', args: [BRAND, { platform: 'chatgpt-web' }] })).status,
    ).toBe(400);
  });

  it('refuses an unknown read, a bad brand id or an unknown option', async () => {
    for (const body of [
      { read: 'prompts', args: [BRAND] },
      { read: 'pageData', args: ['not-a-brand'] },
      { read: 'pageData', args: [BRAND, { limit: 5 }] },
      { read: 'volumes', args: [BRAND, 'extra'] },
    ]) {
      expect((await post(body)).status).toBe(400);
    }
    expect(reads.getPromptsPageData).not.toHaveBeenCalled();
    expect(reads.getPromptVolumes).not.toHaveBeenCalled();
  });

  it("answers 500 without the error's details when the read fails", async () => {
    reads.getPromptsPageData.mockRejectedValue(new Error('statement timeout'));
    const res = await post({ read: 'pageData', args: [BRAND] });
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ error: 'Failed to load' });
  });

  it('answers the sources, null on a database without them yet', async () => {
    client.rpc.mockResolvedValue({ data: null, error: { code: 'PGRST202', message: 'missing' } });
    const res = await post({ read: 'origins', args: [BRAND] });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ data: null });
  });

  describe('tablePage', () => {
    const query = {
      page: 0,
      pageSize: 50,
      search: 'shoe',
      status: 'tracked',
      work: 'all',
      tags: [],
      tagMatch: 'all',
      stage: 'all',
      performance: 'all',
      sort: null,
      dir: 'desc',
      board: false,
      volumes: false,
    };
    const roster = {
      promptSets: [
        {
          prompts: [
            {
              id: 'a',
              text: 'best shoe',
              isActive: true,
              createdAt: '2026-01-01T00:00:00Z',
              tags: [],
            },
            { id: 'b', text: 'socks', isActive: true, createdAt: '2026-01-01T00:00:00Z', tags: [] },
          ],
        },
      ],
      visibility: {},
      positions: {},
      volumes: [],
      quota: null,
      volumesDegraded: false,
      visibilityDegraded: false,
      improving: {},
    };

    it('answers one searched page, reading the roster without the volumes', async () => {
      user = { id: 'tp1' };
      reads.getPromptsPageData.mockResolvedValue(roster);
      const res = await post({ read: 'tablePage', args: [BRAND, { days: 30 }, query] });
      expect(res.status).toBe(200);
      const { data } = await res.json();
      expect(data.rows.map((p: { id: string }) => p.id)).toEqual(['a']);
      expect(data.total).toBe(1);
      expect(reads.getPromptsPageData).toHaveBeenCalledWith(
        BRAND,
        expect.objectContaining({ days: 30, volumes: false }),
      );
      expect(reads.getPromptVolumes).not.toHaveBeenCalled();
    });

    it('answers every row a query matches, past the page, for Select all matching', async () => {
      user = { id: 'tp-matching' };
      const prompts = Array.from({ length: 120 }, (_, i) => ({
        ...roster.promptSets[0].prompts[0],
        id: `m${i}`,
        text: i < 110 ? `shoe ${i}` : `sock ${i}`,
      }));
      reads.getPromptsPageData.mockResolvedValue({ ...roster, promptSets: [{ prompts }] });
      const res = await post({
        read: 'matching',
        args: [BRAND, { days: 30 }, { ...query, page: 1 }],
      });
      const { data } = await res.json();
      expect(data).toHaveLength(110);
      expect(data.every((p: { text: string }) => p.text.startsWith('shoe'))).toBe(true);
    });

    const columns = {
      id: ['a', 'b'],
      added_from: [{ source: 'manual' }, null],
      suggestion_source: [null, 'llm'],
      suggestion_data: [null, null],
    };

    it('reads the sources only for a page that shows or filters by them', async () => {
      user = { id: 'tp-sources' };
      reads.getPromptsPageData.mockResolvedValue(roster);
      client.rpc.mockResolvedValue({ data: columns, error: null });
      const page = async (over: object) => {
        const res = await post({
          read: 'tablePage',
          args: [BRAND, { days: 30 }, { ...query, search: '', ...over }],
        });
        return { status: res.status, data: (await res.json()).data };
      };
      expect('origins' in (await page({})).data).toBe(false);
      expect(client.rpc).not.toHaveBeenCalled();

      const shown = await page({ sources: true, source: null });
      expect(client.rpc).toHaveBeenCalledWith('brand_prompt_sources', { p_brand_id: BRAND });
      expect(shown.data.origins).toEqual({ a: { source: 'manual' }, b: { source: 'agents' } });
      expect(shown.data.sourceCounts).toEqual({ manual: 1, agents: 1 });

      const picked = await page({ sources: true, source: 'agents' });
      expect(picked.data.rows.map((p: { id: string }) => p.id)).toEqual(['b']);
      // Once a minute, however often the page changes.
      expect(client.rpc).toHaveBeenCalledTimes(1);
      expect((await page({ source: 'nope' })).status).toBe(400);
    });

    it('shows the page without sources it cannot read, but never filters by them', async () => {
      user = { id: 'tp-sources-down' };
      reads.getPromptsPageData.mockResolvedValue(roster);
      client.rpc.mockResolvedValue({ data: null, error: { code: '57014', message: 'timeout' } });
      const page = (over: object) =>
        post({
          read: 'tablePage',
          args: [BRAND, { days: 30 }, { ...query, sources: true, ...over }],
        });
      const res = await page({});
      expect(res.status).toBe(200);
      expect((await res.json()).data.origins).toBeNull();
      expect((await page({ source: 'manual' })).status).toBe(500);
    });

    it("keeps a platform's prompts, with that platform's figures", async () => {
      user = { id: 'tp-platform' };
      reads.getPromptsPageData.mockResolvedValue({
        ...roster,
        promptSets: [
          {
            prompts: roster.promptSets[0].prompts.map((p) => ({
              ...p,
              platforms: p.id === 'a' ? ['chatgpt-web'] : ['gemini-web'],
            })),
          },
        ],
      });
      reads.getPromptPlatformFigures.mockResolvedValue({
        included: [{ id: 'chatgpt-web', label: 'ChatGPT' }],
        visibility: [],
        current: {},
        previous: {},
      });
      const res = await post({
        read: 'tablePage',
        args: [BRAND, { days: 30 }, { ...query, search: '', platform: 'chatgpt-web' }],
      });
      const { data } = await res.json();
      expect(data.rows.map((p: { id: string }) => p.id)).toEqual(['a']);
      expect(data.platformCounts).toEqual({ 'chatgpt-web': 1, 'gemini-web': 1 });
      expect(data.positions.a.dots.map((d: { id: string }) => d.id)).toEqual(['chatgpt-web']);
      expect(reads.getPromptPlatformFigures).toHaveBeenCalledTimes(1);
      const unknown = await post({
        read: 'tablePage',
        args: [BRAND, { days: 30 }, { ...query, platform: 'nope' }],
      });
      expect(unknown.status).toBe(400);
    });

    it('reads the roster once a minute however often the page changes', async () => {
      user = { id: 'tp2' };
      reads.getPromptsPageData.mockResolvedValue(roster);
      await post({ read: 'tablePage', args: [BRAND, { days: 30 }, query] });
      await post({ read: 'tablePage', args: [BRAND, { days: 30 }, { ...query, search: '' }] });
      expect(reads.getPromptsPageData).toHaveBeenCalledTimes(1);
    });

    it('filters Lost by the moves of the period closest to the range', async () => {
      user = { id: 'tp3' };
      reads.getPromptsPageData.mockResolvedValue(roster);
      reads.getPromptMoves.mockResolvedValue({
        period: 'month',
        lost: ['b'],
        won: [],
        wonUnavailable: false,
      });
      const res = await post({
        read: 'tablePage',
        args: [BRAND, { days: 90, region: 'de' }, { ...query, search: '', performance: 'lost' }],
      });
      const { data } = await res.json();
      expect(data.rows.map((p: { id: string }) => p.id)).toEqual(['b']);
      expect(data.performanceCounts).toMatchObject({ lost: 1, won: 0 });
      expect(reads.getPromptMoves).toHaveBeenCalledWith(BRAND, { period: 'month', region: 'de' });
    });

    it('refuses a page size it does not offer', async () => {
      const res = await post({
        read: 'tablePage',
        args: [BRAND, null, { ...query, pageSize: 70 }],
      });
      expect(res.status).toBe(400);
    });
  });

  describe('pageData with serverOver', () => {
    const many = (n: number) => ({
      promptSets: [
        {
          prompts: Array.from({ length: n }, (_, i) => ({
            id: `p${i}`,
            text: `prompt ${i}`,
            isActive: true,
            createdAt: '2026-01-01T00:00:00Z',
            tags: [],
            regions: ['US'],
          })),
        },
      ],
      visibility: {},
      positions: {},
      volumes: [],
      quota: null,
      volumesDegraded: false,
      visibilityDegraded: false,
      improving: {},
      tableViews: { mine: null },
    });

    it('answers the roster as before at or under the threshold', async () => {
      user = { id: 'so1' };
      reads.getPromptsPageData.mockResolvedValue(many(3));
      const res = await post({ read: 'pageData', args: [BRAND, { serverOver: 3, first: true }] });
      const { data } = await res.json();
      expect(data.promptSets[0].prompts).toHaveLength(3);
      expect(data.server).toBeUndefined();
    });

    it('answers a summary and no roster over it', async () => {
      user = { id: 'so2' };
      reads.getPromptsPageData.mockResolvedValue(many(4));
      const res = await post({ read: 'pageData', args: [BRAND, { serverOver: 3 }] });
      const { data } = await res.json();
      expect(data.promptSets).toEqual([]);
      expect(data.server).toMatchObject({ promptCount: 4, locations: ['US'] });
      expect(data.server.texts).toBeUndefined();
      expect(data.tableViews).toBeUndefined();

      // The texts are read on their own, once a dialog needs them.
      const texts = await post({ read: 'texts', args: [BRAND, {}] });
      expect((await texts.json()).data).toEqual(['prompt 0', 'prompt 1', 'prompt 2', 'prompt 3']);
      expect(reads.getPromptsPageData).toHaveBeenCalledTimes(1);
    });

    it('shares the roster read with the table page, and reads anew when fresh', async () => {
      user = { id: 'so3' };
      reads.getPromptsPageData.mockResolvedValue(many(4));
      await post({ read: 'pageData', args: [BRAND, { days: 30, serverOver: 3, first: true }] });
      const page = {
        page: 0,
        pageSize: 50,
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
        volumes: false,
      };
      const res = await post({ read: 'tablePage', args: [BRAND, { days: 30 }, page] });
      expect((await res.json()).data.total).toBe(4);
      expect(reads.getPromptsPageData).toHaveBeenCalledTimes(1);
      await post({ read: 'tablePage', args: [BRAND, { days: 30, fresh: true }, page] });
      expect(reads.getPromptsPageData).toHaveBeenCalledTimes(2);
    });

    const table = {
      page: 0,
      pageSize: 50,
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
      volumes: true,
    };

    it("answers the table's first page with the summary, the volumes read beside the roster", async () => {
      user = { id: 'so4' };
      reads.getPromptsPageData.mockResolvedValue(many(60));
      reads.getPromptVolumes.mockResolvedValue({ volumes: [], quota: null });
      const res = await post({ read: 'pageData', args: [BRAND, { serverOver: 3, table }] });
      const { data } = await res.json();
      expect(data.server.promptCount).toBe(60);
      expect(data.serverPage).toMatchObject({ total: 60, page: 0, pageSize: 50 });
      expect(data.serverPage.rows).toHaveLength(50);
      expect(reads.getPromptVolumes).toHaveBeenCalledWith(BRAND);
      expect(reads.getPromptsPageData).toHaveBeenCalledTimes(1);
    });

    it('waits for neither the volumes nor the moves when the page asks for its rows first', async () => {
      user = { id: 'so6' };
      reads.getPromptsPageData.mockResolvedValue(many(60));
      const light = { ...table, volumes: false };
      const res = await post({ read: 'pageData', args: [BRAND, { serverOver: 3, table: light }] });
      const { data } = await res.json();
      expect(data.serverPage.partial).toBe(true);
      expect(data.serverPage.rows).toHaveLength(50);
      expect(reads.getPromptVolumes).not.toHaveBeenCalled();
      expect(reads.getPromptMoves).not.toHaveBeenCalled();

      // Rows that follow them do wait: the Demand sort, a stage, Lost and Won.
      reads.getPromptVolumes.mockResolvedValue({ volumes: [], quota: null });
      await post({ read: 'tablePage', args: [BRAND, {}, { ...light, sort: 'volume' }] });
      expect(reads.getPromptVolumes).toHaveBeenCalledTimes(1);
      await post({ read: 'tablePage', args: [BRAND, {}, { ...light, performance: 'won' }] });
      expect(reads.getPromptMoves).toHaveBeenCalledTimes(1);
    });

    it('tries a failed volumes read once more, then answers the page without them', async () => {
      user = { id: 'so7' };
      reads.getPromptsPageData.mockResolvedValue(many(4));
      reads.getPromptVolumes.mockRejectedValue(new Error('timeout'));
      const res = await post({ read: 'tablePage', args: [BRAND, {}, table] });
      const { data } = await res.json();
      expect(data.volumesDegraded).toBe(true);
      expect(data.rows).toHaveLength(4);
      expect(reads.getPromptVolumes).toHaveBeenCalledTimes(2);
    });

    it("reads an analysis's status alone", async () => {
      reads.getVolumeAnalysisStatus.mockResolvedValue({ running: true });
      const res = await post({ read: 'volumeStatus', args: [BRAND] });
      expect((await res.json()).data).toEqual({ running: true });
      expect(reads.getPromptVolumes).not.toHaveBeenCalled();
    });

    it('sends no page, only the roster, for a brand under the threshold', async () => {
      user = { id: 'so5' };
      reads.getPromptsPageData.mockResolvedValue(many(2));
      reads.getPromptVolumes.mockResolvedValue({ volumes: [], quota: null });
      const res = await post({ read: 'pageData', args: [BRAND, { serverOver: 3, table }] });
      const { data } = await res.json();
      expect(data.promptSets[0].prompts).toHaveLength(2);
      expect(data.serverPage).toBeUndefined();
    });
  });
});
