// @vitest-environment node
import { NextResponse } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * GET /api/v1/answers: a brand's AI answers in full, cursor-paged. The key
 * must be valid, the brand must be its organization's and one its owner may
 * use, every read is limited to that brand and organization, and the params
 * are checked before anything is read.
 */

const ORG = 'org-1';
const BRAND = '11111111-2222-3333-4444-555555555555';
const OTHER_BRAND = '99999999-2222-3333-4444-555555555555';
const PROMPT = 'aaaaaaaa-2222-3333-4444-555555555555';
const COMPETITOR = 'cccccccc-2222-3333-4444-555555555555';

type Call = { table: string; select?: string; ops: unknown[][] };
const calls: Call[] = [];

/** The brands of the fake database: BRAND is ORG's, OTHER_BRAND another organization's. */
const BRANDS = [
  { id: BRAND, organization_id: ORG, sentiment_enabled: true },
  { id: OTHER_BRAND, organization_id: 'org-2', sentiment_enabled: true },
];
let brandRows: typeof BRANDS;

function answerRow(n: number) {
  const id = `00000000-0000-0000-0000-${String(n).padStart(12, '0')}`;
  return {
    id,
    prompt_id: PROMPT,
    created_at: `2026-12-0${n}T03:00:00.123456+00:00`,
    platform: 'chatgpt',
    model_used: 'gpt-5',
    region: 'US',
    response: `Answer ${n} names Acme.`,
    citations: [
      { url: 'https://a.example/x', title: 'A', startIndex: 0, endIndex: 1 },
      { url: 'https://b.example/y', title: '' },
    ],
    mention_count: 2,
    mention_position: 1,
    mentioned_entity_count: 3,
    citation_position: 2,
    competitor_mentions: [
      {
        competitor_id: COMPETITOR,
        name: 'Old name',
        mention_count: 1,
        mention_position: 2,
        sentiment: 'negative',
        sentiment_reason: 'Too pricey.',
      },
      { competitor_id: 'zero', name: 'Not named', mention_count: 0, citation_count: 0 },
    ],
    visibility_score: 72.5,
    sentiment: 'positive',
    search_queries: [
      { query: ' best  running shoes 2026', source_platform: 'chatgpt' },
      { query: 'Best running shoes 2026' },
      { query: 'acme shoe review', engine: 'web' },
      { bad: 1 },
    ] as unknown[],
    follow_up_questions: ['Which is lightest?', 'which is lightest?', ''] as unknown[] | null,
    prompts: { text: 'best running shoes' },
    brands: { organization_id: ORG },
  };
}
let answerRows: ReturnType<typeof answerRow>[];
/** What the runs' read finds, when not the page's own answers. */
let runRows: ReturnType<typeof answerRow>[] | null;
let failRead: boolean;

vi.mock('@/lib/supabase/admin', () => ({
  supabaseAdmin: {
    from: (table: string) => {
      const call: Call = { table, ops: [] };
      calls.push(call);
      let limit = Infinity;
      const result = () => {
        if (table === 'brands') {
          const eqs = call.ops.filter((o) => o[0] === 'eq') as [string, string, unknown][];
          const found = brandRows.find((b) =>
            eqs.every(([, key, value]) => (b as Record<string, unknown>)[key] === value),
          );
          return { data: found ?? null, error: null };
        }
        if (table === 'competitors') {
          return { data: [{ id: COMPETITOR, name: 'Rival Co' }], error: null };
        }
        if (failRead) return { data: null, error: { message: 'statement timeout' } };
        return { data: answerRows.slice(0, limit), error: null };
      };
      const chain = {
        select: (s: string) => {
          call.select = s;
          return chain;
        },
        eq: (...a: unknown[]) => (call.ops.push(['eq', ...a]), chain),
        gte: (...a: unknown[]) => (call.ops.push(['gte', ...a]), chain),
        lte: (...a: unknown[]) => (call.ops.push(['lte', ...a]), chain),
        in: (...a: unknown[]) => (call.ops.push(['in', ...a]), chain),
        or: (...a: unknown[]) => (call.ops.push(['or', ...a]), chain),
        order: (...a: unknown[]) => (call.ops.push(['order', ...a]), chain),
        limit: (n: number) => {
          call.ops.push(['limit', n]);
          limit = n;
          return chain;
        },
        // The runs' read (runsOfPage): every answer, earlier ones of the day included.
        range: (from: number, to: number) => {
          call.ops.push(['range', from, to]);
          return {
            then: (resolve: (value: unknown) => void) =>
              resolve(
                failRead
                  ? { data: null, error: { message: 'statement timeout' } }
                  : { data: (runRows ?? answerRows).slice(from, to + 1), error: null },
              ),
          };
        },
        maybeSingle: async () => result(),
        then: (resolve: (value: unknown) => void) => resolve(result()),
      };
      return chain;
    },
  },
}));

const AUTH = {
  userId: 'user-1',
  email: null,
  organizationId: ORG,
  apiKeyId: 'key-1',
  role: 'admin' as const,
  brandAccess: 'all' as 'all' | readonly string[],
};
let authResult: unknown;
vi.mock('@/lib/mcp-auth', () => ({
  authenticateMcpRequest: vi.fn(async () => authResult),
}));

const { GET } = await import('./route');
const { decodeAnswersCursor } = await import('@/lib/mcp/answers-export');

function get(query: string) {
  return GET(
    new Request(`https://app.example/api/v1/answers?${query}`, {
      headers: { authorization: 'Bearer ans_test' },
    }),
  );
}

const answersRead = () => calls.find((c) => c.table === 'prompt_results');

beforeEach(() => {
  calls.length = 0;
  brandRows = BRANDS.map((b) => ({ ...b }));
  answerRows = [answerRow(1), answerRow(2), answerRow(3)];
  runRows = null;
  authResult = { ...AUTH };
  failRead = false;
});

describe('GET /api/v1/answers: auth', () => {
  it('answers what the key check answers, reading nothing', async () => {
    authResult = NextResponse.json({ error: 'Invalid API key' }, { status: 401 });
    const res = await get(`brand_id=${BRAND}`);
    expect(res.status).toBe(401);
    expect(calls).toHaveLength(0);
  });

  it('passes a rate-limited answer on as it is', async () => {
    authResult = NextResponse.json({ code: 'rate_limited' }, { status: 429 });
    const res = await get(`brand_id=${BRAND}`);
    expect(res.status).toBe(429);
    expect(calls).toHaveLength(0);
  });
});

describe('GET /api/v1/answers: organization scope', () => {
  it("answers 404 for another organization's brand, without reading its answers", async () => {
    const res = await get(`brand_id=${OTHER_BRAND}`);
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: 'Brand not found' });
    expect(answersRead()).toBeUndefined();
    const brandRead = calls.find((c) => c.table === 'brands');
    expect(brandRead?.ops).toContainEqual(['eq', 'organization_id', ORG]);
  });

  it('answers 404 for a brand of the organization the key owner may not use', async () => {
    authResult = { ...AUTH, brandAccess: ['some-other-brand'] };
    const res = await get(`brand_id=${BRAND}`);
    expect(res.status).toBe(404);
    expect(answersRead()).toBeUndefined();
  });

  it('answers 404 for a key without an organization', async () => {
    authResult = { ...AUTH, organizationId: null };
    const res = await get(`brand_id=${BRAND}`);
    expect(res.status).toBe(404);
    expect(calls).toHaveLength(0);
  });

  it("limits the answers' read to the brand and joins it on the organization", async () => {
    const res = await get(`brand_id=${BRAND}`);
    expect(res.status).toBe(200);
    const read = answersRead()!;
    expect(read.ops).toContainEqual(['eq', 'brand_id', BRAND]);
    expect(read.ops).toContainEqual(['eq', 'brands.organization_id', ORG]);
    expect(read.select).toContain('brands!prompt_results_brand_id_fkey!inner(organization_id)');
    const competitorRead = calls.find((c) => c.table === 'competitors')!;
    expect(competitorRead.ops).toContainEqual(['eq', 'brand_id', BRAND]);
  });
});

describe('GET /api/v1/answers: items', () => {
  it('gives each answer in full', async () => {
    const body = await (await get(`brand_id=${BRAND}`)).json();
    expect(body.next_cursor).toBeNull();
    expect(body.answers).toHaveLength(3);
    expect(body.answers[0]).toEqual({
      id: answerRows[0].id,
      prompt: { id: PROMPT, text: 'best running shoes' },
      platform: 'chatgpt',
      model: 'gpt-5',
      region: 'US',
      created_at: '2026-12-01T03:00:00.123456+00:00',
      run: 1,
      response: 'Answer 1 names Acme.',
      citations: [
        { position: 1, url: 'https://a.example/x', title: 'A' },
        { position: 2, url: 'https://b.example/y', title: null },
      ],
      brand: { mention_count: 2, position: 1, brands_named: 3, citation_position: 2 },
      competitors: [
        {
          competitor_id: COMPETITOR,
          name: 'Rival Co',
          mention_count: 1,
          citation_count: 0,
          position: 2,
          sentiment: 'negative',
          sentiment_reason: 'Too pricey.',
        },
      ],
      visibility_score: 72.5,
      sentiment: 'positive',
      fan_outs: [
        { query: 'best running shoes 2026', engine: null, source_platform: 'chatgpt' },
        { query: 'acme shoe review', engine: 'web', source_platform: null },
      ],
      follow_up_questions: ['Which is lightest?'],
    });
    expect(body.sentiment_note).toBeUndefined();
  });

  it('gives empty lists for an answer without fan-outs or follow-ups', async () => {
    answerRows = [{ ...answerRow(1), search_queries: [], follow_up_questions: null }];
    const body = await (await get(`brand_id=${BRAND}`)).json();
    expect(body.answers[0].fan_outs).toEqual([]);
    expect(body.answers[0].follow_up_questions).toEqual([]);
  });

  it('numbers a day’s runs of a prompt on an engine, model and location, earlier pages included', async () => {
    const at = (n: number, time: string, over: Partial<ReturnType<typeof answerRow>> = {}) => ({
      ...answerRow(n),
      created_at: `2026-12-05T${time}:00.000000+00:00`,
      ...over,
    });
    // 03:00 was on an earlier page; this page starts at 09:00.
    const earlier = at(1, '03:00');
    answerRows = [at(2, '09:00'), at(3, '09:30', { region: 'DE' }), at(4, '15:00')];
    runRows = [earlier, ...answerRows];
    const body = await (await get(`brand_id=${BRAND}`)).json();
    expect(body.answers.map((a: { run: number }) => a.run)).toEqual([2, 1, 3]);
    const runRead = calls.filter((c) => c.table === 'prompt_results')[1];
    expect(runRead.ops).toContainEqual(['eq', 'brand_id', BRAND]);
    expect(runRead.ops).toContainEqual(['gte', 'created_at', '2026-12-05T00:00:00Z']);
    expect(runRead.ops).toContainEqual(['lte', 'created_at', answerRows[2].created_at]);
  });

  it('gives no sentiment when the brand has sentiment off', async () => {
    brandRows[0].sentiment_enabled = false;
    const body = await (await get(`brand_id=${BRAND}`)).json();
    expect(body.answers[0].sentiment).toBeNull();
    expect(body.answers[0].competitors[0]).toMatchObject({
      sentiment: null,
      sentiment_reason: null,
    });
    expect(body.sentiment_note).toMatch(/Sentiment analysis is off/);
  });
});

describe('GET /api/v1/answers: paging', () => {
  it('reads oldest first by created_at then id, one row past the page', async () => {
    await get(`brand_id=${BRAND}`);
    const ops = answersRead()!.ops;
    expect(ops).toContainEqual(['order', 'created_at', { ascending: true }]);
    expect(ops).toContainEqual(['order', 'id', { ascending: true }]);
    expect(ops).toContainEqual(['limit', 101]);
  });

  it('gives a cursor at the last item of a full page, and reads after it', async () => {
    const first = await (await get(`brand_id=${BRAND}&limit=2`)).json();
    expect(first.answers).toHaveLength(2);
    expect(decodeAnswersCursor(first.next_cursor)).toEqual({
      created_at: answerRows[1].created_at,
      id: answerRows[1].id,
    });

    calls.length = 0;
    answerRows = [answerRow(3)];
    const second = await (
      await get(`brand_id=${BRAND}&limit=2&cursor=${encodeURIComponent(first.next_cursor)}`)
    ).json();
    expect(second.answers).toHaveLength(1);
    expect(second.next_cursor).toBeNull();
    const c = answerRow(2);
    expect(answersRead()!.ops).toContainEqual([
      'or',
      `created_at.gt."${c.created_at}",and(created_at.eq."${c.created_at}",id.gt.${c.id})`,
    ]);
  });

  it('refuses a cursor that is not one of ours', async () => {
    const forged = Buffer.from(
      JSON.stringify({ created_at: '2026-12-01),id.gt.(0', id: 'x' }),
    ).toString('base64url');
    for (const cursor of ['not-a-cursor', forged]) {
      const res = await get(`brand_id=${BRAND}&cursor=${cursor}`);
      expect(res.status).toBe(400);
    }
    expect(calls).toHaveLength(0);
  });
});

describe('GET /api/v1/answers: filters and limits', () => {
  it('filters by dates, platform and prompt, the last day included', async () => {
    const res = await get(
      `brand_id=${BRAND}&date_from=2026-12-01&date_to=2026-12-07&platform=perplexity&prompt_id=${PROMPT}`,
    );
    expect(res.status).toBe(200);
    const ops = answersRead()!.ops;
    expect(ops).toContainEqual(['gte', 'created_at', '2026-12-01']);
    expect(ops).toContainEqual(['lte', 'created_at', '2026-12-07T23:59:59.999Z']);
    expect(ops).toContainEqual(['eq', 'platform', 'perplexity']);
    expect(ops).toContainEqual(['eq', 'prompt_id', PROMPT]);
  });

  it('takes a page of up to 500', async () => {
    await get(`brand_id=${BRAND}&limit=500`);
    expect(answersRead()!.ops).toContainEqual(['limit', 501]);
  });

  it.each([
    ['', 'brand_id is required'],
    ['brand_id=nope', 'brand_id must be a UUID'],
    [`brand_id=${BRAND}&limit=0`, 'limit must be a number between 1 and 500'],
    [`brand_id=${BRAND}&limit=501`, 'limit must be a number between 1 and 500'],
    [`brand_id=${BRAND}&limit=abc`, 'limit must be a number between 1 and 500'],
    [`brand_id=${BRAND}&limit=1.5`, 'limit must be a number between 1 and 500'],
    [`brand_id=${BRAND}&date_from=yesterday`, 'date_from must be a date'],
    [`brand_id=${BRAND}&date_to=2026-12-01,id.gt.0`, 'date_to must be a date'],
    [`brand_id=${BRAND}&platform=Chat%20GPT`, 'platform is not valid'],
    [`brand_id=${BRAND}&prompt_id=1`, 'prompt_id must be a UUID'],
  ])('answers 400 for %s', async (query, message) => {
    const res = await get(query);
    expect(res.status).toBe(400);
    expect((await res.json()).error).toContain(message);
    expect(calls).toHaveLength(0);
  });

  it('answers 500 with the message when the read fails', async () => {
    failRead = true;
    const res = await get(`brand_id=${BRAND}`);
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ error: 'statement timeout' });
  });
});

describe('GET /api/v1/answers: format=csv', () => {
  it('gives a row per answer, and the next page in the Link header', async () => {
    const res = await get(`brand_id=${BRAND}&format=csv&limit=2`);
    expect(res.headers.get('content-disposition')).toBe('attachment; filename="answers.csv"');
    const lines = (await res.text()).split('\n');
    expect(lines[0]).toBe(
      'id,prompt.id,prompt.text,platform,model,region,created_at,run,brand.mention_count,brand.position,brand.brands_named,visibility_score,sentiment,response,citations,competitors,brand.citation_position,fan_outs,follow_up_questions',
    );
    expect(lines[1]).toContain('best running shoes');

    const json = await (await get(`brand_id=${BRAND}&limit=2`)).json();
    const next = new URL(res.headers.get('link')!.match(/^<(.+)>; rel="next"$/)![1], 'http://x');
    expect(next.searchParams.get('cursor')).toBe(json.next_cursor);
    expect(next.searchParams.get('format')).toBe('csv');
  });
});
