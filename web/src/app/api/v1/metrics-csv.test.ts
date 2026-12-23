// @vitest-environment node
import { NextResponse } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const AUTH = {
  userId: 'user-1',
  email: null,
  organizationId: 'org-1',
  apiKeyId: 'key-1',
  role: 'admin' as const,
  brandAccess: 'all' as const,
};

let authResult: unknown;

vi.mock('@/lib/mcp-auth', () => ({
  authenticateMcpRequest: vi.fn(async () => authResult),
}));

const trendResult = {
  granularity: 'day',
  buckets: [
    {
      date: '2026-06-01',
      result_count: 2,
      avg_visibility_score: 40,
      total_mentions: 3,
      total_citations: 1,
      avg_competitor_score: 20,
      ai_visibility_score: 21.4,
    },
  ],
};

const comparisonResult = {
  brand: {
    id: 'b1',
    name: 'Acme',
    avg_visibility_score: 50,
    total_mentions: 10,
    total_citations: 4,
    appearance_count: 5,
    visible_prompts: 2,
    prompt_count: 3,
    visibility_rate_pct: 66.7,
    ai_visibility_score: 55,
  },
  competitors: [
    {
      competitor_id: 'c1',
      name: 'Rival',
      type: 'direct',
      avg_visibility_score: 30,
      total_mentions: 5,
      total_citations: 2,
      appearance_count: 4,
      visible_prompts: 1,
      prompt_count: 3,
      visibility_rate_pct: 33.3,
      ai_visibility_score: 20,
    },
  ],
  share_of_voice: {
    overall_sov_pct: 66.7,
    total_brand_mentions: 10,
    total_competitor_mentions: 5,
    by_platform: [],
  },
};

const citationsResult = {
  totals: {
    domains: 1,
    urls: 1,
    citations: 2,
    results_with_citations: 1,
    avg_citations_per_result: 2,
  },
  source_type_breakdown: [{ category: 'editorial', count: 1, pct: 100 }],
  top_domains: [
    {
      domain: 'example.com',
      category: 'editorial',
      total_citations: 2,
      results_citing: 1,
      usage_pct: 100,
      models: ['gpt-5'],
      article_types: [{ type: 'listicle', count: 1 }],
    },
  ],
  top_urls: [
    {
      url: 'https://example.com/a',
      domain: 'example.com',
      category: 'editorial',
      title: 'A',
      total_citations: 2,
      results_citing: 1,
      usage_pct: 100,
      article_type: null,
    },
  ],
};

const aiTrafficResult = {
  tracking: 'active',
  total_visits: 5,
  platform_breakdown: [{ platform: 'chatgpt', visits: 3 }],
  top_pages: [{ url: '/pricing', visits: 2 }],
  country_breakdown: [{ country: 'US', visits: 5 }],
};

const promptPerfResult = {
  brand: { id: 'b1', name: 'Acme' },
  window: { dateFrom: null, dateTo: null },
  total: 1,
  prompts: [
    {
      prompt_id: 'p1',
      prompt_text: 'best shoes',
      topic_name: 'Shoes',
      result_count: 2,
      avg_visibility: 40,
      total_mentions: 3,
      total_citations: 1,
      avg_competitor_score: 10,
    },
  ],
};

const shoppingResult = {
  cards: [
    {
      id: 's1',
      prompt_result_id: 'r1',
      brand_id: 'b1',
      position: 1,
      product_title: 'Shoe, red',
      product_brand: 'Acme',
      price_amount: 99.5,
      price_currency: 'USD',
      image_url: null,
      merchant_url: 'https://shop.example/s1',
      merchant_domain: 'shop.example',
      rating: null,
      review_count: null,
      raw: { sku: 7 },
      matched_brand_id: 'b1',
      matched_brand_role: 'own',
      platform: 'chatgpt',
      region: 'US',
      created_at: '2026-06-01T00:00:00Z',
    },
  ],
  next_cursor: 'next123',
};

vi.mock('@/lib/mcp/data', () => ({
  getVisibilityTrendFor: vi.fn(async () => trendResult),
  getCompetitorComparisonFor: vi.fn(async () => comparisonResult),
  listCitationsFor: vi.fn(async () => citationsResult),
  getAiTrafficFor: vi.fn(async () => aiTrafficResult),
  getPromptPerformanceFor: vi.fn(async () => promptPerfResult),
  listShoppingCards: vi.fn(async () => shoppingResult),
  NOT_IN_PLAN: Symbol('NOT_IN_PLAN'),
  SHOPPING_NOT_IN_PLAN: { error: 'plan_limit' },
  CITATION_SOURCE_FILTERS: ['all', 'owned', 'competitor', 'external'],
}));

const { getVisibilityTrendFor } = await import('@/lib/mcp/data');
const { GET: trendGET } = await import('@/app/api/mcp/visibility-trend/route');
const { GET: compGET } = await import('@/app/api/mcp/competitor-comparison/route');
const { GET: citationsGET } = await import('@/app/api/v1/citations/route');
const { GET: trafficGET } = await import('@/app/api/v1/ai-traffic/route');
const { GET: promptGET } = await import('@/app/api/mcp/prompt-performance/route');
const { GET: shoppingGET } = await import('@/app/api/mcp/shopping-cards/route');

function req(path: string) {
  return new Request(`https://app.example${path}`, {
    headers: { authorization: 'Bearer ans_test' },
  });
}

beforeEach(() => {
  authResult = { ...AUTH };
});

async function csv(res: Response, name: string): Promise<string[]> {
  expect(res.status).toBe(200);
  expect(res.headers.get('content-type')).toBe('text/csv; charset=utf-8');
  expect(res.headers.get('content-disposition')).toBe(`attachment; filename="${name}.csv"`);
  const text = Buffer.from(await res.arrayBuffer()).toString('utf8');
  expect(text[0]).toBe('\uFEFF');
  return text.slice(1).split('\n');
}

describe('Public Metrics API with format=csv', () => {
  it('visibility-trend: a row per bucket', async () => {
    const res = await trendGET(req('/api/v1/visibility-trend?brand_id=b1&format=csv'));
    expect(res.headers.get('link')).toBeNull();
    expect(await csv(res, 'visibility-trend')).toEqual([
      'date,result_count,avg_visibility_score,total_mentions,total_citations,avg_competitor_score,ai_visibility_score',
      '2026-06-01,2,40,3,1,20,21.4',
    ]);
  });

  it('keeps the header when there is no data', async () => {
    vi.mocked(getVisibilityTrendFor).mockResolvedValueOnce({ granularity: 'day', buckets: [] });
    const res = await trendGET(req('/api/v1/visibility-trend?brand_id=b1&format=csv'));
    expect(await csv(res, 'visibility-trend')).toEqual([
      'date,result_count,avg_visibility_score,total_mentions,total_citations,avg_competitor_score,ai_visibility_score',
    ]);
  });

  it('competitor-comparison: the brand, then its competitors', async () => {
    const res = await compGET(req('/api/v1/competitor-comparison?brand_id=b1&format=csv'));
    expect(await csv(res, 'competitor-comparison')).toEqual([
      'entity,id,name,type,avg_visibility_score,total_mentions,total_citations,appearance_count,visible_prompts,prompt_count,visibility_rate_pct,ai_visibility_score',
      'brand,b1,Acme,,50,10,4,5,2,3,66.7,55',
      'competitor,c1,Rival,direct,30,5,2,4,1,3,33.3,20',
    ]);
  });

  it('citations: the domains, then the URLs', async () => {
    const res = await citationsGET(req('/api/v1/citations?brand_id=b1&format=csv'));
    expect(await csv(res, 'citations')).toEqual([
      'list,domain,url,title,category,total_citations,results_citing,usage_pct,models,article_types,article_type',
      'domain,example.com,,,editorial,2,1,100,"[""gpt-5""]","[{""type"":""listicle"",""count"":1}]",',
      'url,example.com,https://example.com/a,A,editorial,2,1,100,,,',
    ]);
  });

  it('ai-traffic: platforms, pages and countries', async () => {
    const res = await trafficGET(req('/api/v1/ai-traffic?brand_id=b1&format=csv'));
    expect(await csv(res, 'ai-traffic')).toEqual([
      'list,name,visits',
      'platform,chatgpt,3',
      'page,/pricing,2',
      'country,US,5',
    ]);
  });

  it('prompt-performance: a row per prompt', async () => {
    const res = await promptGET(req('/api/v1/prompt-performance?brand_id=b1&format=csv'));
    expect(await csv(res, 'prompt-performance')).toEqual([
      'prompt_id,prompt_text,topic_name,result_count,avg_visibility,total_mentions,total_citations,avg_competitor_score',
      'p1,best shoes,Shoes,2,40,3,1,10',
    ]);
  });

  it('shopping-cards: a row per card, and the next page in the Link header', async () => {
    const res = await shoppingGET(
      req('/api/v1/shopping-cards?brand_id=b1&role=own&format=csv&cursor=old'),
    );
    expect(res.headers.get('link')).toBe(
      '</api/v1/shopping-cards?brand_id=b1&role=own&format=csv&cursor=next123>; rel="next"',
    );
    expect(await csv(res, 'shopping-cards')).toEqual([
      'id,prompt_result_id,brand_id,position,product_title,product_brand,price_amount,price_currency,image_url,merchant_url,merchant_domain,rating,review_count,matched_brand_id,matched_brand_role,platform,region,created_at,raw',
      's1,r1,b1,1,"Shoe, red",Acme,99.5,USD,,https://shop.example/s1,shop.example,,,b1,own,chatgpt,US,2026-06-01T00:00:00Z,"{""sku"":7}"',
    ]);
  });

  it('answers JSON without the parameter, and with format=json', async () => {
    for (const query of ['', '&format=json']) {
      const res = await trendGET(req(`/api/v1/visibility-trend?brand_id=b1${query}`));
      expect(await res.json()).toEqual(trendResult);
    }
  });

  it('refuses another format', async () => {
    const res = await trendGET(req('/api/v1/visibility-trend?brand_id=b1&format=xml'));
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: 'format must be "json" or "csv"' });
  });

  it('passes on a refused or rate-limited key as it is', async () => {
    authResult = NextResponse.json({ error: 'rate_limited' }, { status: 429 });
    const res = await trendGET(req('/api/v1/visibility-trend?brand_id=b1&format=csv'));
    expect(res.status).toBe(429);
  });
});
