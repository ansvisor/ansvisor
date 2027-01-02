import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({
  generateText: vi.fn(),
  fetch: vi.fn(),
  tools: { type: 'function', name: 'web_search' },
}));

vi.mock('ai', () => ({ generateText: (...args) => state.generateText(...args) }));
vi.mock('./ai-provider.js', () => ({
  resolveModel: vi.fn(() => 'resolved-model'),
  webSearchTools: vi.fn(() => state.tools),
}));
vi.mock('./logger.js', () => ({
  logger: { warn: vi.fn(), error: vi.fn(), info: vi.fn() },
}));

import { searchResults, serpProviderOrder, webResearch } from './web-research.js';
import { logger } from './logger.js';

// Stubbed before every test: unstubAllGlobals in afterEach would otherwise
// hand later tests the real fetch, and they would call Tavily for real.
beforeEach(() => {
  vi.stubGlobal('fetch', (...args) => state.fetch(...args));
});

/** What suggestion research does when its search options fail. */

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  state.tools = { type: 'function', name: 'web_search' };
  vi.clearAllMocks();
});

const TAVILY_RESULTS = {
  results: [
    { title: 'A', url: 'https://a', content: 'a' },
    { title: 'B', url: 'https://b', content: 'b' },
  ],
};
const CLORO_RESULTS = {
  result: {
    organicResults: [
      { title: 'A', link: 'https://a', snippet: 'a' },
      { title: 'B', link: 'https://b', snippet: 'b' },
    ],
  },
};
const SCRAPEDO_RESULTS = {
  organic_results: [
    { title: 'A', link: 'https://a', snippet: 'a' },
    { title: 'B', link: 'https://b', snippet: 'b' },
  ],
};
const FIRECRAWL_RESULTS = {
  success: true,
  data: {
    web: [
      { title: 'A', url: 'https://a', description: 'a' },
      { title: 'B', url: 'https://b', description: 'b' },
    ],
  },
};

const KEENABLE_RESULTS = {
  results: [
    { title: 'A', url: 'https://a', snippet: 'a', description: '' },
    { title: 'B', url: 'https://b', snippet: 'b', description: '' },
  ],
};

const SPECSTREAM_RESULTS = {
  data: {
    sources: [
      { url: 'https://a', title: 'A', snippet: 'a', published: '2026-11-01', highlights: [] },
      { url: 'https://b', title: 'B', snippet: '', published: null, highlights: ['b1', 'b2'] },
    ],
  },
};

const TINYFISH_RESULTS = {
  query: 'aeo tools & brands',
  results: [
    {
      position: 1,
      site_name: 'a.example',
      title: 'A',
      url: 'https://a',
      snippet: 'a',
      date: 'Jul 28, 2026',
    },
    { position: 2, site_name: 'b.example', title: 'B', url: 'https://b', snippet: 'b' },
  ],
  total_results: 2,
  page: 0,
};

describe('webResearch', () => {
  it('carries the search with Tavily when a key is set', async () => {
    vi.stubEnv('TAVILY_API_KEY', 'tvly_test');
    state.generateText
      .mockResolvedValueOnce({ text: 'how banks measure aeo' })
      .mockResolvedValueOnce({ text: 'the synthesis' });
    state.fetch.mockResolvedValue({ ok: true, json: async () => TAVILY_RESULTS });

    const result = await webResearch('google/gemini-3-flash', 'research this');

    expect(result).toEqual({ text: 'the synthesis', searched: true, sources: 2 });
    expect(state.fetch).toHaveBeenCalledTimes(1);
    expect(state.fetch.mock.calls[0][0]).toBe('https://api.tavily.com/search');
    expect(JSON.parse(state.fetch.mock.calls[0][1].body).query).toBe('how banks measure aeo');
  });

  it('falls back to the provider search tool when Tavily fails', async () => {
    vi.stubEnv('TAVILY_API_KEY', 'tvly_test');
    state.generateText
      .mockResolvedValueOnce({ text: 'a query' })
      .mockResolvedValueOnce({ text: 'grounded answer', sources: [{}, {}] });
    state.fetch.mockRejectedValue(new Error('tavily down'));

    const result = await webResearch('google/gemini-3-flash', 'research this');

    expect(result).toEqual({ text: 'grounded answer', searched: true, sources: 2 });
    expect(state.fetch).toHaveBeenCalledTimes(1);
  });

  it('falls through to Cloro when Tavily comes up empty', async () => {
    vi.stubEnv('TAVILY_API_KEY', 'tvly_test');
    vi.stubEnv('CLORO_API_KEY', 'cloro_test');
    vi.stubEnv('WEB_RESEARCH_PROVIDERS', 'tavily,cloro');
    state.generateText.mockImplementation(({ prompt }) =>
      Promise.resolve(
        prompt.includes('Use these web research results')
          ? { text: 'the cloro synthesis' }
          : { text: 'a query' },
      ),
    );
    state.fetch
      .mockResolvedValueOnce({ ok: true, json: async () => ({ results: [] }) })
      .mockResolvedValueOnce({ ok: true, json: async () => CLORO_RESULTS });

    const result = await webResearch('google/gemini-3-flash', 'research this');

    expect(result).toEqual({ text: 'the cloro synthesis', searched: true, sources: 2 });
    expect(state.fetch).toHaveBeenCalledTimes(2);
    expect(state.fetch.mock.calls[1][0]).toBe('https://api.cloro.dev/v1/monitor/google');
  });

  it('falls through to Scrape.do when Tavily and Cloro both fail', async () => {
    vi.stubEnv('TAVILY_API_KEY', 'tvly_test');
    vi.stubEnv('CLORO_API_KEY', 'cloro_test');
    vi.stubEnv('SCRAPEDO_API_KEY', 'sd_test');
    vi.stubEnv('WEB_RESEARCH_PROVIDERS', 'tavily,cloro,scrapedo');
    state.generateText.mockImplementation(({ prompt }) =>
      Promise.resolve(
        prompt.includes('Use these web research results')
          ? { text: 'the scrape.do synthesis' }
          : { text: 'a query' },
      ),
    );
    state.fetch
      .mockRejectedValueOnce(new Error('tavily down'))
      .mockRejectedValueOnce(new Error('cloro down'))
      .mockResolvedValueOnce({ ok: true, json: async () => SCRAPEDO_RESULTS });

    const result = await webResearch('google/gemini-3-flash', 'research this');

    expect(result).toEqual({ text: 'the scrape.do synthesis', searched: true, sources: 2 });
    expect(state.fetch).toHaveBeenCalledTimes(3);
    expect(String(state.fetch.mock.calls[2][0])).toContain('api.scrape.do/plugin/google/search');
  });

  it('falls through to Firecrawl when Tavily fails', async () => {
    vi.stubEnv('TAVILY_API_KEY', 'tvly_test');
    vi.stubEnv('FIRECRAWL_API_KEY', 'fc_test');
    vi.stubEnv('WEB_RESEARCH_PROVIDERS', 'tavily,firecrawl');
    state.generateText.mockImplementation(({ prompt }) =>
      Promise.resolve(
        prompt.includes('Use these web research results')
          ? { text: 'the firecrawl synthesis' }
          : { text: 'a query' },
      ),
    );
    state.fetch
      .mockRejectedValueOnce(new Error('tavily down'))
      .mockResolvedValueOnce({ ok: true, json: async () => FIRECRAWL_RESULTS });

    const result = await webResearch('google/gemini-3-flash', 'research this');

    expect(result).toEqual({ text: 'the firecrawl synthesis', searched: true, sources: 2 });
    expect(state.fetch).toHaveBeenCalledTimes(2);
    expect(state.fetch.mock.calls[1][0]).toBe('https://api.firecrawl.dev/v2/search');
    const init = state.fetch.mock.calls[1][1];
    expect(init.headers.Authorization).toBe('Bearer fc_test');
    expect(init.signal).toBeInstanceOf(AbortSignal);
    expect(JSON.parse(init.body)).toMatchObject({ query: 'a query', limit: 8 });
    const synthesis = state.generateText.mock.calls[1][0].prompt;
    expect(synthesis).toContain('[A](https://a)\na');
  });

  it('falls back past Firecrawl when it returns no results', async () => {
    vi.stubEnv('FIRECRAWL_API_KEY', 'fc_test');
    vi.stubEnv('WEB_RESEARCH_PROVIDERS', 'firecrawl');
    state.generateText
      .mockResolvedValueOnce({ text: 'a query' })
      .mockResolvedValueOnce({ text: 'grounded answer', sources: [{}] });
    state.fetch.mockResolvedValueOnce({
      ok: true,
      json: async () => ({ success: true, data: { web: [] } }),
    });

    const result = await webResearch('google/gemini-3-flash', 'research this');

    expect(result).toEqual({ text: 'grounded answer', searched: true, sources: 1 });
    expect(state.fetch).toHaveBeenCalledTimes(1);
  });

  it('skips Firecrawl when its API key is unset', async () => {
    vi.stubEnv('TAVILY_API_KEY', 'tvly_test');
    vi.stubEnv('FIRECRAWL_API_KEY', '');
    vi.stubEnv('WEB_RESEARCH_PROVIDERS', 'firecrawl,tavily');
    state.generateText
      .mockResolvedValueOnce({ text: 'a query' })
      .mockResolvedValueOnce({ text: 'the synthesis' });
    state.fetch.mockResolvedValue({ ok: true, json: async () => TAVILY_RESULTS });

    await webResearch('google/gemini-3-flash', 'research this');

    expect(state.fetch).toHaveBeenCalledTimes(1);
    expect(state.fetch.mock.calls[0][0]).toBe('https://api.tavily.com/search');
  });

  it('skips providers whose API key is unset', async () => {
    vi.stubEnv('TAVILY_API_KEY', 'tvly_test');
    state.generateText
      .mockResolvedValueOnce({ text: 'a query' })
      .mockResolvedValueOnce({ text: 'the synthesis' });
    state.fetch.mockResolvedValue({ ok: true, json: async () => TAVILY_RESULTS });

    await webResearch('google/gemini-3-flash', 'research this');

    expect(state.fetch).toHaveBeenCalledTimes(1);
    expect(state.fetch.mock.calls[0][0]).toBe('https://api.tavily.com/search');
  });

  it('orders the chain from WEB_RESEARCH_PROVIDERS', () => {
    vi.stubEnv('TAVILY_API_KEY', 'tvly_test');
    vi.stubEnv('CLORO_API_KEY', 'cloro_test');
    vi.stubEnv('SCRAPEDO_API_KEY', 'sd_test');
    vi.stubEnv('WEB_RESEARCH_PROVIDERS', 'cloro, tavily, bogus, scrapedo');

    expect(serpProviderOrder().map((p) => p.name)).toEqual(['cloro', 'tavily', 'scrapedo']);
  });

  it('places Firecrawl where WEB_RESEARCH_PROVIDERS names it', () => {
    vi.stubEnv('TAVILY_API_KEY', 'tvly_test');
    vi.stubEnv('SCRAPEDO_API_KEY', 'sd_test');
    vi.stubEnv('FIRECRAWL_API_KEY', 'fc_test');
    vi.stubEnv('WEB_RESEARCH_PROVIDERS', 'Firecrawl, tavily, scrapedo');

    expect(serpProviderOrder().map((p) => p.name)).toEqual(['firecrawl', 'tavily', 'scrapedo']);
  });

  it('drops a provider named in WEB_RESEARCH_PROVIDERS with its key unset', () => {
    vi.stubEnv('TAVILY_API_KEY', 'tvly_test');
    vi.stubEnv('SCRAPEDO_API_KEY', 'sd_test');
    vi.stubEnv('WEB_RESEARCH_PROVIDERS', 'tavily,cloro,scrapedo');

    expect(serpProviderOrder().map((p) => p.name)).toEqual(['tavily', 'scrapedo']);
  });

  it('defaults to Tavily alone even when every key is set', () => {
    vi.stubEnv('TAVILY_API_KEY', 'tvly_test');
    vi.stubEnv('CLORO_API_KEY', 'cloro_test');
    vi.stubEnv('SCRAPEDO_API_KEY', 'sd_test');
    vi.stubEnv('FIRECRAWL_API_KEY', 'fc_test');
    vi.stubEnv('CONTEXT_DEV_API_KEY', 'ctxt_test');

    expect(serpProviderOrder().map((p) => p.name)).toEqual(['tavily']);
  });

  it('runs Keenable keyless on the public endpoint when it is named', async () => {
    vi.stubEnv('WEB_RESEARCH_PROVIDERS', 'keenable');
    vi.stubEnv('KEENABLE_API_KEY', '');
    state.generateText
      .mockResolvedValueOnce({ text: 'a query' })
      .mockResolvedValueOnce({ text: 'the synthesis' });
    state.fetch.mockResolvedValue({ ok: true, json: async () => KEENABLE_RESULTS });

    const out = await webResearch('google/gemini-3-flash', 'research this');

    expect(out).toEqual({ text: 'the synthesis', searched: true, sources: 2 });
    expect(state.fetch).toHaveBeenCalledTimes(1);
    expect(state.fetch.mock.calls[0][0]).toBe('https://api.keenable.ai/v1/search/public');
    const init = state.fetch.mock.calls[0][1];
    expect(init.headers['X-Keenable-Title']).toBe('Ansvisor');
    expect(init.headers['X-API-Key']).toBeUndefined();
    expect(init.signal).toBeInstanceOf(AbortSignal);
    expect(JSON.parse(init.body)).toEqual({
      query: 'a query',
      max_results: 8,
      snippet_max_length: 1000,
      disable_cards: true,
    });
    const synthesis = state.generateText.mock.calls[1][0].prompt;
    expect(synthesis).toContain('[A](https://a)\na');
  });

  it('uses the keyed Keenable endpoint when KEENABLE_API_KEY is set', async () => {
    vi.stubEnv('WEB_RESEARCH_PROVIDERS', 'keenable');
    vi.stubEnv('KEENABLE_API_KEY', 'kn_test');
    state.generateText
      .mockResolvedValueOnce({ text: 'a query' })
      .mockResolvedValueOnce({ text: 'the synthesis' });
    state.fetch.mockResolvedValue({ ok: true, json: async () => KEENABLE_RESULTS });

    await webResearch('google/gemini-3-flash', 'research this');

    expect(state.fetch.mock.calls[0][0]).toBe('https://api.keenable.ai/v1/search');
    expect(state.fetch.mock.calls[0][1].headers['X-API-Key']).toBe('kn_test');
  });

  it('falls back past Keenable when it fails and drops rows without a usable url', async () => {
    vi.stubEnv('WEB_RESEARCH_PROVIDERS', 'keenable');
    state.generateText
      .mockResolvedValueOnce({ text: 'a query' })
      .mockResolvedValueOnce({ text: 'grounded answer', sources: [{}] });
    state.fetch.mockResolvedValueOnce({
      ok: true,
      json: async () => ({ results: [{ title: 'x', url: 42 }, 'row', { title: 'y' }] }),
    });

    const out = await webResearch('google/gemini-3-flash', 'research this');

    expect(out).toEqual({ text: 'grounded answer', searched: true, sources: 1 });
    expect(logger.warn).toHaveBeenCalledWith(
      { err: 'Keenable returned no results' },
      'keenable research failed; falling back',
    );
  });

  it('keeps Keenable out of the default chain', () => {
    vi.stubEnv('TAVILY_API_KEY', 'tvly_test');
    vi.stubEnv('KEENABLE_API_KEY', 'kn_test');

    expect(serpProviderOrder().map((p) => p.name)).toEqual(['tavily']);
  });

  it('places keyless Keenable where WEB_RESEARCH_PROVIDERS names it', () => {
    vi.stubEnv('TAVILY_API_KEY', 'tvly_test');
    vi.stubEnv('KEENABLE_API_KEY', '');
    vi.stubEnv('WEB_RESEARCH_PROVIDERS', 'tavily, Keenable, cloro');

    expect(serpProviderOrder().map((p) => p.name)).toEqual(['tavily', 'keenable']);
  });

  it('carries the search with SpecStream when it is named and keyed', async () => {
    vi.stubEnv('WEB_RESEARCH_PROVIDERS', 'specstream');
    vi.stubEnv('SPECSTREAM_API_KEY', 'ss_test');
    state.generateText
      .mockResolvedValueOnce({ text: 'aeo tools & brands' })
      .mockResolvedValueOnce({ text: 'the synthesis' });
    state.fetch.mockResolvedValue({ ok: true, json: async () => SPECSTREAM_RESULTS });

    const out = await webResearch('google/gemini-3-flash', 'research this');

    expect(out).toEqual({ text: 'the synthesis', searched: true, sources: 2 });
    expect(state.fetch).toHaveBeenCalledTimes(1);
    expect(state.fetch.mock.calls[0][0]).toBe(
      'https://api.specstream.ai/v1/web-search?q=aeo+tools+%26+brands&num=8&speed=fast',
    );
    const init = state.fetch.mock.calls[0][1];
    expect(init.method).toBeUndefined();
    expect(init.headers).toEqual({ Authorization: 'Bearer ss_test' });
    expect(init.signal).toBeInstanceOf(AbortSignal);
    expect(init.redirect).toBe('error');
    const synthesis = state.generateText.mock.calls[1][0].prompt;
    expect(synthesis).toContain('[A](https://a)\na');
    expect(synthesis).toContain('[B](https://b)\nb1 b2');
  });

  it('reads SpecStream sources under data, not at the top level', async () => {
    vi.stubEnv('WEB_RESEARCH_PROVIDERS', 'specstream');
    vi.stubEnv('SPECSTREAM_API_KEY', 'ss_test');
    state.generateText
      .mockResolvedValueOnce({ text: 'a query' })
      .mockResolvedValueOnce({ text: 'grounded answer', sources: [{}] });
    state.fetch.mockResolvedValueOnce({
      ok: true,
      json: async () => ({ sources: SPECSTREAM_RESULTS.data.sources }),
    });

    const out = await webResearch('google/gemini-3-flash', 'research this');

    expect(out).toEqual({ text: 'grounded answer', searched: true, sources: 1 });
    expect(logger.warn).toHaveBeenCalledWith(
      { err: 'SpecStream returned no results' },
      'specstream research failed; falling back',
    );
  });

  it('drops SpecStream rows without a usable url', async () => {
    vi.stubEnv('WEB_RESEARCH_PROVIDERS', 'specstream');
    vi.stubEnv('SPECSTREAM_API_KEY', 'ss_test');
    state.generateText
      .mockResolvedValueOnce({ text: 'a query' })
      .mockResolvedValueOnce({ text: 'the synthesis' });
    state.fetch.mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        data: {
          sources: [
            { title: 'x', url: 42, snippet: 'x' },
            'row',
            { title: 'y', snippet: 'y' },
            { title: 'Z', url: 'https://z', snippet: 'z', published: null },
          ],
        },
      }),
    });

    const out = await webResearch('google/gemini-3-flash', 'research this');

    expect(out).toEqual({ text: 'the synthesis', searched: true, sources: 1 });
    const synthesis = state.generateText.mock.calls[1][0].prompt;
    expect(synthesis).toContain('[Z](https://z)\nz');
    expect(synthesis).not.toContain('[y]');
  });

  it.each([
    [401, 'invalid_api_key', 'Invalid API key'],
    [402, 'insufficient_credit', 'Out of credit'],
    [429, 'rate_limited', 'Too many requests, retry later'],
  ])(
    'logs SpecStream error.message on HTTP %i and falls through',
    async (status, code, message) => {
      vi.stubEnv('WEB_RESEARCH_PROVIDERS', 'specstream,tavily');
      vi.stubEnv('SPECSTREAM_API_KEY', 'ss_test');
      vi.stubEnv('TAVILY_API_KEY', 'tvly_test');
      state.generateText
        .mockResolvedValueOnce({ text: 'a query' })
        .mockResolvedValueOnce({ text: 'the synthesis' });
      state.fetch
        .mockResolvedValueOnce({
          ok: false,
          status,
          json: async () => ({ error: { code, message, details: {} } }),
        })
        .mockResolvedValueOnce({ ok: true, json: async () => TAVILY_RESULTS });

      const out = await webResearch('google/gemini-3-flash', 'research this');

      expect(out).toEqual({ text: 'the synthesis', searched: true, sources: 2 });
      expect(state.fetch.mock.calls[1][0]).toBe('https://api.tavily.com/search');
      expect(logger.warn).toHaveBeenCalledWith(
        { err: `SpecStream search HTTP ${status}: ${message}` },
        'specstream research failed; falling back',
      );
    },
  );

  it('keeps the status when a SpecStream error body is not JSON', async () => {
    vi.stubEnv('WEB_RESEARCH_PROVIDERS', 'specstream');
    vi.stubEnv('SPECSTREAM_API_KEY', 'ss_test');
    state.generateText
      .mockResolvedValueOnce({ text: 'a query' })
      .mockResolvedValueOnce({ text: 'grounded answer', sources: [] });
    state.fetch.mockResolvedValueOnce({
      ok: false,
      status: 502,
      json: async () => {
        throw new SyntaxError('Unexpected token <');
      },
    });

    await webResearch('google/gemini-3-flash', 'research this');

    expect(logger.warn).toHaveBeenCalledWith(
      { err: 'SpecStream search HTTP 502' },
      'specstream research failed; falling back',
    );
  });

  it('keeps SpecStream out of the default chain', () => {
    vi.stubEnv('TAVILY_API_KEY', 'tvly_test');
    vi.stubEnv('SPECSTREAM_API_KEY', 'ss_test');

    expect(serpProviderOrder().map((p) => p.name)).toEqual(['tavily']);
  });

  it('drops SpecStream from the chain when its key is unset', () => {
    vi.stubEnv('TAVILY_API_KEY', 'tvly_test');
    vi.stubEnv('SPECSTREAM_API_KEY', '');
    vi.stubEnv('WEB_RESEARCH_PROVIDERS', 'SpecStream, tavily');

    expect(serpProviderOrder().map((p) => p.name)).toEqual(['tavily']);
  });

  it('places SpecStream where WEB_RESEARCH_PROVIDERS names it', () => {
    vi.stubEnv('TAVILY_API_KEY', 'tvly_test');
    vi.stubEnv('SPECSTREAM_API_KEY', 'ss_test');
    vi.stubEnv('WEB_RESEARCH_PROVIDERS', 'SpecStream, tavily');

    expect(serpProviderOrder().map((p) => p.name)).toEqual(['specstream', 'tavily']);
  });

  it('distills the query once for the whole chain', async () => {
    vi.stubEnv('TAVILY_API_KEY', 'tvly_test');
    vi.stubEnv('CLORO_API_KEY', 'cloro_test');
    vi.stubEnv('WEB_RESEARCH_PROVIDERS', 'tavily,cloro');
    state.generateText
      .mockResolvedValueOnce({ text: 'one shared query' })
      .mockResolvedValueOnce({ text: 'the cloro synthesis' });
    state.fetch
      .mockRejectedValueOnce(new Error('tavily down'))
      .mockResolvedValueOnce({ ok: true, json: async () => CLORO_RESULTS });

    const result = await webResearch('google/gemini-3-flash', 'research this');

    expect(result).toEqual({ text: 'the cloro synthesis', searched: true, sources: 2 });
    expect(state.generateText).toHaveBeenCalledTimes(2);
    expect(JSON.parse(state.fetch.mock.calls[1][1].body).query).toBe('one shared query');
  });

  it('skips the chain and falls back when query distillation fails', async () => {
    vi.stubEnv('TAVILY_API_KEY', 'tvly_test');
    state.generateText
      .mockRejectedValueOnce(new Error('429 quota exceeded'))
      .mockResolvedValueOnce({ text: 'grounded answer', sources: [{}, {}] });

    const result = await webResearch('google/gemini-3-flash', 'research this');

    expect(result).toEqual({ text: 'grounded answer', searched: true, sources: 2 });
    expect(state.fetch).not.toHaveBeenCalled();
  });

  it('gives the Tavily search a timeout', async () => {
    vi.stubEnv('TAVILY_API_KEY', 'tvly_test');
    state.generateText
      .mockResolvedValueOnce({ text: 'a query' })
      .mockResolvedValueOnce({ text: 'the synthesis' });
    state.fetch.mockResolvedValue({ ok: true, json: async () => TAVILY_RESULTS });

    await webResearch('google/gemini-3-flash', 'research this');

    expect(state.fetch.mock.calls[0][1].signal).toBeInstanceOf(AbortSignal);
  });

  it('surfaces a grounded-call failure that is not a quota wall', async () => {
    state.generateText.mockRejectedValueOnce(
      Object.assign(new Error('API key not valid'), { statusCode: 400 }),
    );

    await expect(webResearch('google/gemini-3-flash', 'research this')).rejects.toThrow(
      'API key not valid',
    );
    expect(state.generateText).toHaveBeenCalledTimes(1);
  });

  it('treats a retried-out 429 as a quota wall', async () => {
    state.generateText
      .mockRejectedValueOnce(
        Object.assign(new Error('Failed after 3 attempts'), {
          lastError: { statusCode: 429, message: 'Too Many Requests' },
        }),
      )
      .mockResolvedValueOnce({ text: 'from the model alone' });

    const result = await webResearch('google/gemini-3-flash', 'research this');

    expect(result).toEqual({ text: 'from the model alone', searched: false, sources: 0 });
  });

  it('survives a quota wall on the provider search and still returns research', async () => {
    state.generateText
      .mockRejectedValueOnce(new Error('429 quota exceeded'))
      .mockResolvedValueOnce({ text: 'from the model alone' });

    const result = await webResearch('google/gemini-3-flash', 'research this');

    expect(result).toEqual({ text: 'from the model alone', searched: false, sources: 0 });
  });

  it('counts an answer without text as a failed one, down the whole chain', async () => {
    // What a prompt the provider blocks for safety comes back as.
    const blocked = { text: '', finishReason: 'content-filter' };
    vi.stubEnv('TAVILY_API_KEY', 'tvly_test');
    state.fetch.mockResolvedValue({ ok: true, json: async () => TAVILY_RESULTS });
    state.generateText
      .mockResolvedValueOnce({ text: 'a query' })
      .mockResolvedValueOnce(blocked) // Tavily's synthesis
      .mockResolvedValueOnce(blocked) // the provider's own search
      .mockResolvedValueOnce({ text: 'from the model alone' });

    const result = await webResearch('google/gemini-3-flash', 'research this');

    expect(result).toEqual({ text: 'from the model alone', searched: false, sources: 0 });
    expect(state.generateText).toHaveBeenCalledTimes(4);
  });

  it('throws when the model alone returns no text either', async () => {
    state.tools = null;
    state.generateText.mockResolvedValueOnce({ text: '', finishReason: 'content-filter' });

    await expect(webResearch('google/gemini-3-flash', 'research this')).rejects.toThrow(
      'the model returned no text',
    );
  });

  it('researches from the model alone when nothing offers search', async () => {
    state.tools = null;
    state.generateText.mockResolvedValueOnce({ text: 'plain answer' });

    const result = await webResearch('openai/gpt-5-mini', 'research this');

    expect(result).toEqual({ text: 'plain answer', searched: false, sources: 0 });
    expect(state.fetch).not.toHaveBeenCalled();
  });
});

describe('Context research', () => {
  const page = {
    title: 'A',
    url: 'https://example.com/a',
    highlights: { code: 'SUCCESS', highlights: ['first passage', 'second passage'] },
  };

  beforeEach(() => {
    state.generateText.mockReset();
    state.fetch.mockReset();
    vi.stubEnv('CONTEXT_DEV_API_KEY', 'ctxt_test');
    vi.stubEnv('WEB_RESEARCH_PROVIDERS', 'context');
    state.tools = null;
    state.generateText
      .mockResolvedValueOnce({ text: 'a query' })
      .mockResolvedValueOnce({ text: 'the synthesis' });
  });

  it('synthesizes successful Highlights with citations and a bounded request', async () => {
    state.fetch.mockResolvedValueOnce({ ok: true, json: async () => ({ results: [page] }) });

    expect(await webResearch('openrouter/test', 'research this')).toEqual({
      text: 'the synthesis',
      searched: true,
      sources: 1,
    });
    const [url, init] = state.fetch.mock.calls[0];
    expect(url).toBe('https://api.context.dev/v1/web/search');
    expect(init.headers.Authorization).toBe('Bearer ctxt_test');
    expect(init.redirect).toBe('error');
    expect(init.signal).toBeInstanceOf(AbortSignal);
    expect(JSON.parse(init.body)).toEqual({
      query: 'a query',
      numResults: 8,
      highlightsOptions: { enabled: true },
    });
    expect(state.generateText.mock.calls[1][0].prompt).toContain(
      '[A](https://example.com/a)\nfirst passage\nsecond passage',
    );
  });

  it('keeps explicit order and skips an unset key', () => {
    vi.stubEnv('TAVILY_API_KEY', 'tvly_test');
    vi.stubEnv('WEB_RESEARCH_PROVIDERS', 'tavily, Context');
    expect(serpProviderOrder().map((p) => p.name)).toEqual(['tavily', 'context']);
    vi.stubEnv('CONTEXT_DEV_API_KEY', '');
    expect(serpProviderOrder().map((p) => p.name)).toEqual(['tavily']);
  });

  it('counts only usable Highlights from valid source URLs', async () => {
    state.fetch.mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        results: [
          page,
          { ...page, highlights: { code: 'TIMEOUT', highlights: ['unverified'] } },
          { ...page, highlights: { code: 'SUCCESS', highlights: [' ', null, 4] } },
          ...['javascript:alert(1)', 'not a url', 'https://user:secret@example.com'].map((url) => ({
            ...page,
            url,
          })),
          null,
        ],
      }),
    });
    const result = await webResearch('openrouter/test', 'research this');
    expect(result.sources).toBe(1);
    expect(state.generateText.mock.calls[1][0].prompt).not.toContain('unverified');
  });

  it.each([
    null,
    { results: {} },
    { results: [] },
    { partial: true, results: [page] },
    { results: [{ ...page, highlights: { code: 'ERROR', highlights: ['failed'] } }] },
  ])('does not call unavailable evidence searched: %j', async (body) => {
    state.fetch.mockResolvedValueOnce({ ok: true, json: async () => body });
    expect(await webResearch('openrouter/test', 'research this')).toEqual({
      text: 'the synthesis',
      searched: false,
      sources: 0,
    });
  });

  it.each([401, 402, 429, 500])(
    'falls through on HTTP %i without reading its payload',
    async (status) => {
      const json = vi.fn(async () => ({ error: 'ctxt_test' }));
      state.fetch.mockResolvedValueOnce({ ok: false, status, json });
      const result = await webResearch('openrouter/test', 'research this');
      expect(result.searched).toBe(false);
      expect(json).not.toHaveBeenCalled();
      expect(JSON.stringify(logger.warn.mock.calls)).not.toContain('ctxt_test');
    },
  );

  it.each(['network', 'timeout', 'redirect', 'bad-json'])(
    'keeps %s diagnostics secret-free',
    async (kind) => {
      const error = new Error(`${kind}: ctxt_test and ctxt_\\u0074est`);
      error.cause = { headers: { Authorization: 'Bearer ctxt_test' } };
      if (kind === 'bad-json') {
        state.fetch.mockResolvedValueOnce({
          ok: true,
          json: async () => {
            throw error;
          },
        });
      } else {
        state.fetch.mockRejectedValueOnce(error);
      }
      expect((await webResearch('openrouter/test', 'research this')).searched).toBe(false);
      expect(logger.warn).toHaveBeenCalledWith('context research failed; falling back');
      expect(JSON.stringify(logger.warn.mock.calls)).not.toContain('ctxt_');
    },
  );
});

describe('TinyFish research', () => {
  it('carries the search with TinyFish when it is named and keyed', async () => {
    vi.stubEnv('WEB_RESEARCH_PROVIDERS', 'tinyfish');
    vi.stubEnv('TINYFISH_API_KEY', 'tf_test');
    state.generateText
      .mockResolvedValueOnce({ text: 'aeo tools & brands' })
      .mockResolvedValueOnce({ text: 'the synthesis' });
    state.fetch.mockResolvedValue({ ok: true, json: async () => TINYFISH_RESULTS });

    const out = await webResearch('google/gemini-3-flash', 'research this');

    expect(out).toEqual({ text: 'the synthesis', searched: true, sources: 2 });
    expect(state.fetch).toHaveBeenCalledTimes(1);
    expect(state.fetch.mock.calls[0][0]).toBe(
      'https://api.search.tinyfish.ai/?query=aeo+tools+%26+brands&location=US&language=en',
    );
    const init = state.fetch.mock.calls[0][1];
    expect(init.method).toBeUndefined();
    expect(init.headers).toEqual({ 'X-API-Key': 'tf_test', 'X-TF-Client-Name': 'Ansvisor' });
    expect(init.signal).toBeInstanceOf(AbortSignal);
    expect(init.redirect).toBe('error');
    const synthesis = state.generateText.mock.calls[1][0].prompt;
    expect(synthesis).toContain('[A](https://a)\na');
    expect(synthesis).toContain('[B](https://b)\nb');
  });

  it('sends WEB_RESEARCH_COUNTRY to TinyFish as an upper-case location, in English', async () => {
    vi.stubEnv('WEB_RESEARCH_PROVIDERS', 'tinyfish');
    vi.stubEnv('TINYFISH_API_KEY', 'tf_test');
    vi.stubEnv('WEB_RESEARCH_COUNTRY', ' gb ');
    state.generateText
      .mockResolvedValueOnce({ text: 'a query' })
      .mockResolvedValueOnce({ text: 'the synthesis' });
    state.fetch.mockResolvedValue({ ok: true, json: async () => TINYFISH_RESULTS });

    await webResearch('google/gemini-3-flash', 'research this');

    const url = new URL(state.fetch.mock.calls[0][0]);
    expect(url.searchParams.get('location')).toBe('GB');
    expect(url.searchParams.get('language')).toBe('en');
    expect(url.searchParams.get('query')).toBe('a query');
  });

  it('drops TinyFish rows without a usable url', async () => {
    vi.stubEnv('WEB_RESEARCH_PROVIDERS', 'tinyfish');
    vi.stubEnv('TINYFISH_API_KEY', 'tf_test');
    state.generateText
      .mockResolvedValueOnce({ text: 'a query' })
      .mockResolvedValueOnce({ text: 'the synthesis' });
    state.fetch.mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        results: [
          { title: 'x', url: 42, snippet: 'x' },
          'row',
          null,
          { title: 'y', snippet: 'y' },
          { title: 'j', url: 'javascript:alert(1)', snippet: 'j' },
          { title: 'c', url: 'https://u:p@c.example', snippet: 'c' },
          { title: null, url: 'https://z', snippet: null },
        ],
      }),
    });

    const out = await webResearch('google/gemini-3-flash', 'research this');

    expect(out).toEqual({ text: 'the synthesis', searched: true, sources: 1 });
    const synthesis = state.generateText.mock.calls[1][0].prompt;
    expect(synthesis).toContain('[](https://z)\n');
    expect(synthesis).not.toContain('[y]');
    expect(synthesis).not.toContain('javascript:');
    expect(synthesis).not.toContain('c.example');
  });

  it('sends at most 8 TinyFish rows to synthesis', async () => {
    vi.stubEnv('WEB_RESEARCH_PROVIDERS', 'tinyfish');
    vi.stubEnv('TINYFISH_API_KEY', 'tf_test');
    state.generateText
      .mockResolvedValueOnce({ text: 'a query' })
      .mockResolvedValueOnce({ text: 'the synthesis' });
    state.fetch.mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        results: Array.from({ length: 10 }, (_, i) => ({
          title: `T${i}`,
          url: `https://r${i}.example`,
          snippet: `s${i}`,
        })),
      }),
    });

    const out = await webResearch('google/gemini-3-flash', 'research this');

    expect(out.sources).toBe(8);
    expect(state.generateText.mock.calls[1][0].prompt).not.toContain('r8.example');
  });

  it('logs a blank TinyFish key instead of skipping silently', async () => {
    vi.stubEnv('WEB_RESEARCH_PROVIDERS', 'tinyfish');
    vi.stubEnv('TINYFISH_API_KEY', '   ');
    state.generateText
      .mockResolvedValueOnce({ text: 'a query' })
      .mockResolvedValueOnce({ text: 'grounded answer', sources: [] });

    await webResearch('google/gemini-3-flash', 'research this');

    expect(state.fetch).not.toHaveBeenCalled();
    expect(logger.warn).toHaveBeenCalledWith(
      { err: 'TINYFISH_API_KEY is blank' },
      'tinyfish research failed; falling back',
    );
  });

  it.each([
    [401, 'Invalid or expired API key'],
    [402, 'Insufficient credits'],
    [429, 'Rate limit exceeded'],
  ])('logs TinyFish error.message on HTTP %i and falls through', async (status, message) => {
    vi.stubEnv('WEB_RESEARCH_PROVIDERS', 'tinyfish,tavily');
    vi.stubEnv('TINYFISH_API_KEY', 'tf_test');
    vi.stubEnv('TAVILY_API_KEY', 'tvly_test');
    state.generateText
      .mockResolvedValueOnce({ text: 'a query' })
      .mockResolvedValueOnce({ text: 'the synthesis' });
    state.fetch
      .mockResolvedValueOnce({
        ok: false,
        status,
        json: async () => ({ error: { code: 'X', message } }),
      })
      .mockResolvedValueOnce({ ok: true, json: async () => TAVILY_RESULTS });

    const out = await webResearch('google/gemini-3-flash', 'research this');

    expect(out).toEqual({ text: 'the synthesis', searched: true, sources: 2 });
    expect(logger.warn).toHaveBeenCalledWith(
      { err: `TinyFish search HTTP ${status}: ${message}` },
      'tinyfish research failed; falling back',
    );
  });

  it('caps a long TinyFish error message and survives a non-JSON body', async () => {
    vi.stubEnv('WEB_RESEARCH_PROVIDERS', 'tinyfish');
    vi.stubEnv('TINYFISH_API_KEY', 'tf_test');
    state.generateText
      .mockResolvedValueOnce({ text: 'a query' })
      .mockResolvedValueOnce({ text: 'grounded answer', sources: [] });
    state.fetch.mockResolvedValueOnce({
      ok: false,
      status: 400,
      json: async () => ({ error: { message: 'm'.repeat(5000) } }),
    });

    await webResearch('google/gemini-3-flash', 'research this');
    expect(logger.warn).toHaveBeenCalledWith(
      { err: `TinyFish search HTTP 400: ${'m'.repeat(300)}` },
      'tinyfish research failed; falling back',
    );

    vi.clearAllMocks();
    state.generateText
      .mockResolvedValueOnce({ text: 'a query' })
      .mockResolvedValueOnce({ text: 'grounded answer', sources: [] });
    state.fetch.mockResolvedValueOnce({
      ok: false,
      status: 503,
      json: async () => {
        throw new SyntaxError('Unexpected token <');
      },
    });

    await webResearch('google/gemini-3-flash', 'research this');
    expect(logger.warn).toHaveBeenCalledWith(
      { err: 'TinyFish search HTTP 503' },
      'tinyfish research failed; falling back',
    );
  });

  it('refuses a TinyFish key a header cannot carry, without echoing it', async () => {
    vi.stubEnv('WEB_RESEARCH_PROVIDERS', 'tinyfish');
    vi.stubEnv('TINYFISH_API_KEY', 'tf_se\ncret');
    state.generateText
      .mockResolvedValueOnce({ text: 'a query' })
      .mockResolvedValueOnce({ text: 'grounded answer', sources: [] });

    await webResearch('google/gemini-3-flash', 'research this');

    expect(state.fetch).not.toHaveBeenCalled();
    expect(logger.warn).toHaveBeenCalledWith(
      { err: 'TINYFISH_API_KEY has invalid characters' },
      'tinyfish research failed; falling back',
    );
    expect(JSON.stringify(vi.mocked(logger.warn).mock.calls)).not.toContain('cret');
  });

  it('skips tinyfish without its key and trims a padded one', async () => {
    vi.stubEnv('WEB_RESEARCH_PROVIDERS', 'tinyfish,tavily');
    vi.stubEnv('TAVILY_API_KEY', 'tvly_test');
    expect(serpProviderOrder().map((p) => p.name)).toEqual(['tavily']);

    vi.stubEnv('TINYFISH_API_KEY', '  tf_test\n');
    state.generateText
      .mockResolvedValueOnce({ text: 'a query' })
      .mockResolvedValueOnce({ text: 'the synthesis' });
    state.fetch.mockResolvedValue({ ok: true, json: async () => TINYFISH_RESULTS });

    await webResearch('google/gemini-3-flash', 'research this');
    expect(state.fetch.mock.calls[0][1].headers['X-API-Key']).toBe('tf_test');
  });
});

describe('SearchApi research', () => {
  const SEARCHAPI_RESULTS = {
    search_metadata: { status: 'Success' },
    organic_results: [
      { position: 1, title: 'A', link: 'https://a', domain: 'a', snippet: 'a' },
      { position: 2, title: 'B', link: 'https://b', domain: 'b', snippet: 'b' },
    ],
  };
  /** The chain is SearchApi alone, so a failure ends in the provider's own tool. */
  const research = async (answer) => {
    state.generateText
      .mockResolvedValueOnce({ text: 'aeo tools & brands' })
      .mockResolvedValueOnce({ text: 'the synthesis', sources: [] });
    if (answer) state.fetch.mockResolvedValueOnce(answer);
    return webResearch('google/gemini-3-flash', 'research this');
  };
  const ok = (body) => ({ ok: true, json: async () => body });
  const lastPrompt = () => state.generateText.mock.calls[1][0].prompt;

  beforeEach(() => {
    vi.stubEnv('WEB_RESEARCH_PROVIDERS', 'searchapi');
    vi.stubEnv('SEARCHAPI_API_KEY', 'sa_test');
  });

  it('carries the search with SearchApi when it is named and keyed', async () => {
    const out = await research(ok(SEARCHAPI_RESULTS));

    expect(out).toEqual({ text: 'the synthesis', searched: true, sources: 2 });
    expect(state.fetch).toHaveBeenCalledTimes(1);
    const [url, init] = state.fetch.mock.calls[0];
    expect(url).toBe(
      'https://www.searchapi.io/api/v1/search?engine=google&q=aeo+tools+%26+brands&gl=us&hl=en',
    );
    expect(init.method).toBeUndefined();
    expect(init.headers).toEqual({ Authorization: 'Bearer sa_test' });
    expect(init.signal).toBeInstanceOf(AbortSignal);
    expect(init.redirect).toBe('error');
    expect(lastPrompt()).toContain('[A](https://a)\na');
    expect(lastPrompt()).toContain('[B](https://b)\nb');
  });

  it('sends WEB_RESEARCH_COUNTRY to SearchApi as a lower-case gl, in English', async () => {
    vi.stubEnv('WEB_RESEARCH_COUNTRY', ' BR ');
    await research(ok(SEARCHAPI_RESULTS));

    const url = new URL(state.fetch.mock.calls[0][0]);
    expect(url.searchParams.get('gl')).toBe('br');
    expect(url.searchParams.get('hl')).toBe('en');
  });

  it('names the site of a Google redirect in the title, and only there', async () => {
    const goto = 'https://www.google.com/goto?url=x';
    await research(
      ok({
        organic_results: [
          { title: 'Hidden', link: goto, domain: 'hidden.example', snippet: 'h' },
          { title: 'Unknown', link: goto, snippet: 'u' },
          { title: 'Odd', link: goto, domain: { a: 1 }, snippet: 'o' },
          { title: 'Direct', link: 'https://direct.example/goto', domain: 'direct.example' },
          { title: 'Own', link: 'https://www.google.com/maps', domain: 'google.com' },
          { title: 'Lookalike', link: 'https://notgoogle.com/goto', domain: 'notgoogle.com' },
        ],
      }),
    );

    expect(lastPrompt()).toContain(`[Hidden (hidden.example)](${goto})\nh`);
    expect(lastPrompt()).toContain(`[Unknown](${goto})\nu`);
    expect(lastPrompt()).toContain(`[Odd](${goto})\no`);
    expect(lastPrompt()).toContain('[Direct](https://direct.example/goto)\n');
    expect(lastPrompt()).toContain('[Own](https://www.google.com/maps)\n');
    expect(lastPrompt()).toContain('[Lookalike](https://notgoogle.com/goto)\n');
  });

  it('drops SearchApi rows without a usable link and sends at most 8', async () => {
    const out = await research(
      ok({
        organic_results: [
          null,
          'row',
          { title: 'x', link: 42 },
          { title: 'y' },
          { title: 'j', link: 'javascript:alert(1)' },
          { title: 'c', link: 'https://u:p@c.example' },
          { title: 'c', link: 'https://u@c.example' },
          { title: 'c', link: 'https://:p@c.example' },
          { title: null, link: 'https://z', snippet: null },
          ...Array.from({ length: 9 }, (_, i) => ({
            title: `T${i}`,
            link: `https://r${i}.example`,
          })),
        ],
      }),
    );

    expect(out.sources).toBe(8);
    expect(lastPrompt()).toContain('[](https://z)\n');
    expect(lastPrompt()).toContain('r6.example');
    expect(lastPrompt()).not.toContain('r7.example');
    expect(lastPrompt()).not.toContain('javascript:');
    expect(lastPrompt()).not.toContain('c.example');
  });

  it.each([
    ['HTTP 401', { ok: false, status: 401 }, 'SearchApi search HTTP 401'],
    [
      'no matches',
      ok({ search_metadata: {}, error: "Google didn't return any results." }),
      'SearchApi returned no results',
    ],
    ['an empty answer', ok({ search_metadata: {} }), 'SearchApi returned no results'],
    ['another error on a 200', ok({ error: 'PAYLOAD' }), 'SearchApi reported an error'],
    [
      'a body that is not JSON',
      { ok: true, json: async () => JSON.parse('PAYLOAD') },
      'SearchApi returned invalid JSON',
    ],
  ])('logs %s from SearchApi and falls through', async (_, answer, err) => {
    vi.stubEnv('WEB_RESEARCH_PROVIDERS', 'searchapi,tavily');
    vi.stubEnv('TAVILY_API_KEY', 'tvly_test');
    state.fetch.mockResolvedValueOnce(answer).mockResolvedValueOnce(ok(TAVILY_RESULTS));

    const out = await research();

    expect(out).toEqual({ text: 'the synthesis', searched: true, sources: 2 });
    expect(state.fetch).toHaveBeenCalledTimes(2);
    expect(logger.warn).toHaveBeenCalledWith({ err }, 'searchapi research failed; falling back');
  });

  it.each([
    ['   ', 'SEARCHAPI_API_KEY is blank'],
    ['sa_se\ncret', 'SEARCHAPI_API_KEY has invalid characters'],
  ])('refuses the SearchApi key %j without a request or an echo', async (key, err) => {
    vi.stubEnv('SEARCHAPI_API_KEY', key);
    await research();

    expect(state.fetch).not.toHaveBeenCalled();
    expect(logger.warn).toHaveBeenCalledWith({ err }, 'searchapi research failed; falling back');
    expect(JSON.stringify(vi.mocked(logger.warn).mock.calls)).not.toContain('cret');
  });

  it('skips searchapi without its key and trims a padded one', async () => {
    vi.stubEnv('SEARCHAPI_API_KEY', '');
    expect(serpProviderOrder()).toEqual([]);

    vi.stubEnv('SEARCHAPI_API_KEY', '  sa_test\n');
    await research(ok(SEARCHAPI_RESULTS));
    expect(state.fetch.mock.calls[0][1].headers.Authorization).toBe('Bearer sa_test');
  });
});

describe('Automatio research', () => {
  const AUTOMATIO_RESULTS = {
    success: true,
    data: {
      success: true,
      results: [
        { title: 'A', url: 'https://a', description: 'a', content: '' },
        { title: 'B', url: 'https://b', description: 'b', content: '' },
      ],
    },
    automatio: { credits_charged: 1 },
  };
  /** The chain is Automatio alone, so a failure ends in the provider's own tool. */
  const research = async (answer) => {
    state.generateText
      .mockResolvedValueOnce({ text: 'aeo tools & brands' })
      .mockResolvedValueOnce({ text: 'the synthesis', sources: [] });
    if (answer) state.fetch.mockResolvedValueOnce(answer);
    return webResearch('google/gemini-3-flash', 'research this');
  };
  const ok = (body) => ({ ok: true, json: async () => body });
  const sent = () => JSON.parse(state.fetch.mock.calls[0][1].body);
  const lastPrompt = () => state.generateText.mock.calls[1][0].prompt;

  beforeEach(() => {
    vi.stubEnv('WEB_RESEARCH_PROVIDERS', 'automatio');
    vi.stubEnv('AUTOMATIO_API_KEY', 'am_test');
  });

  it('carries the search with Automatio when it is named and keyed', async () => {
    const out = await research(ok(AUTOMATIO_RESULTS));

    expect(out).toEqual({ text: 'the synthesis', searched: true, sources: 2 });
    expect(state.fetch).toHaveBeenCalledTimes(1);
    const [url, init] = state.fetch.mock.calls[0];
    expect(url).toBe('https://automatio.ai/api/v1/tools/web_search');
    expect(init.method).toBe('POST');
    expect(init.headers).toEqual({
      'Content-Type': 'application/json',
      Authorization: 'Bearer am_test',
    });
    expect(sent()).toEqual({ query: 'aeo tools & brands', country: 'us', language: 'en' });
    expect(init.signal).toBeInstanceOf(AbortSignal);
    expect(init.redirect).toBe('error');
    expect(lastPrompt()).toContain('[A](https://a)\na');
    expect(lastPrompt()).toContain('[B](https://b)\nb');
  });

  it('sends WEB_RESEARCH_COUNTRY to Automatio in lower case, in English', async () => {
    vi.stubEnv('WEB_RESEARCH_COUNTRY', ' BR ');
    await research(ok(AUTOMATIO_RESULTS));

    expect(sent()).toMatchObject({ country: 'br', language: 'en' });
  });

  it('drops Automatio rows without a usable address and sends at most 8', async () => {
    const out = await research(
      ok({
        data: {
          results: [
            null,
            'row',
            { title: 'x', url: 42 },
            { title: 'y' },
            { title: 'j', url: 'javascript:alert(1)' },
            { title: 'c', url: 'https://u:p@c.example' },
            { title: null, url: 'https://z', description: null },
            ...Array.from({ length: 9 }, (_, i) => ({
              title: `T${i}`,
              url: `https://r${i}.example`,
            })),
          ],
        },
      }),
    );

    expect(out.sources).toBe(8);
    expect(lastPrompt()).toContain('[](https://z)\n');
    expect(lastPrompt()).toContain('r6.example');
    expect(lastPrompt()).not.toContain('r7.example');
    expect(lastPrompt()).not.toContain('javascript:');
    expect(lastPrompt()).not.toContain('c.example');
  });

  const refused = (status, json) => ({ ok: false, status, json });
  it.each([
    [
      'a wrong key',
      refused(401, async () => ({ error: 'Invalid API key' })),
      'Automatio search HTTP 401: Invalid API key',
    ],
    [
      'a long error, cut to 300 characters',
      refused(400, async () => ({ error: 'x'.repeat(301) })),
      `Automatio search HTTP 400: ${'x'.repeat(300)}`,
    ],
    [
      'an error that is not JSON',
      refused(503, async () => JSON.parse('PAYLOAD')),
      'Automatio search HTTP 503',
    ],
    [
      'an error without a text',
      refused(500, async () => ({ error: { a: 1 } })),
      'Automatio search HTTP 500',
    ],
    ['no matches', ok({ success: true, data: { results: [] } }), 'Automatio returned no results'],
    ['an answer without data', ok({ success: true }), 'Automatio returned no results'],
    [
      'a body that is not JSON',
      { ok: true, json: async () => JSON.parse('PAYLOAD') },
      'Automatio returned invalid JSON',
    ],
  ])('logs %s from Automatio and falls through', async (_, answer, err) => {
    vi.stubEnv('WEB_RESEARCH_PROVIDERS', 'automatio,tavily');
    vi.stubEnv('TAVILY_API_KEY', 'tvly_test');
    state.fetch.mockResolvedValueOnce(answer).mockResolvedValueOnce(ok(TAVILY_RESULTS));

    const out = await research();

    expect(out).toEqual({ text: 'the synthesis', searched: true, sources: 2 });
    expect(state.fetch).toHaveBeenCalledTimes(2);
    expect(logger.warn).toHaveBeenCalledWith({ err }, 'automatio research failed; falling back');
  });

  it.each([
    ['   ', 'AUTOMATIO_API_KEY is blank'],
    ['am_se\ncret', 'AUTOMATIO_API_KEY has invalid characters'],
  ])('refuses the Automatio key %j without a request or an echo', async (key, err) => {
    vi.stubEnv('AUTOMATIO_API_KEY', key);
    await research();

    expect(state.fetch).not.toHaveBeenCalled();
    expect(logger.warn).toHaveBeenCalledWith({ err }, 'automatio research failed; falling back');
    expect(JSON.stringify(vi.mocked(logger.warn).mock.calls)).not.toContain('cret');
  });

  it('sends no request to Automatio for an empty query', async () => {
    expect(await searchResults('', { country: 'US', language: 'en' })).toBeNull();
    expect(state.fetch).not.toHaveBeenCalled();
  });

  it('skips automatio without its key and trims a padded one', async () => {
    vi.stubEnv('AUTOMATIO_API_KEY', '');
    expect(serpProviderOrder()).toEqual([]);

    vi.stubEnv('AUTOMATIO_API_KEY', '  am_test\n');
    await research(ok(AUTOMATIO_RESULTS));
    expect(state.fetch.mock.calls[0][1].headers.Authorization).toBe('Bearer am_test');
  });
});

describe('searchResults', () => {
  const PLACE = { country: 'TR', language: 'tr' };
  const ok = (body) => ({ ok: true, json: async () => body });

  it('gives the results as they are, with no model call', async () => {
    vi.stubEnv('TAVILY_API_KEY', 'tvly_test');
    state.fetch.mockResolvedValue(ok(TAVILY_RESULTS));

    expect(await searchResults('kışlık bot', PLACE)).toEqual([
      { title: 'A', url: 'https://a', snippet: 'a' },
      { title: 'B', url: 'https://b', snippet: 'b' },
    ]);
    expect(JSON.parse(state.fetch.mock.calls[0][1].body).query).toBe('kışlık bot');
    expect(state.generateText).not.toHaveBeenCalled();
  });

  it('searches from the country and in the language given, not the install’s', async () => {
    vi.stubEnv('WEB_RESEARCH_COUNTRY', 'GB');
    for (const name of ['CLORO', 'SCRAPEDO', 'TINYFISH', 'SEARCHAPI']) {
      vi.stubEnv(`${name}_API_KEY`, 'key');
    }
    vi.stubEnv('WEB_RESEARCH_PROVIDERS', 'cloro,scrapedo,tinyfish,searchapi');
    state.fetch.mockResolvedValue(ok({}));

    expect(await searchResults('kışlık bot', PLACE)).toBeNull();

    const [cloro, ...rest] = state.fetch.mock.calls;
    expect(JSON.parse(cloro[1].body).country).toBe('TR');
    const [scrapedo, tinyfish, searchapi] = rest.map(([url]) => new URL(url).searchParams);
    expect([scrapedo.get('gl'), scrapedo.get('hl')]).toEqual(['tr', 'tr']);
    expect([tinyfish.get('location'), tinyfish.get('language')]).toEqual(['TR', 'tr']);
    expect([searchapi.get('gl'), searchapi.get('hl')]).toEqual(['tr', 'tr']);
  });

  it('goes on to the next provider when one fails or finds no web address', async () => {
    vi.stubEnv('TAVILY_API_KEY', 'tvly_test');
    vi.stubEnv('FIRECRAWL_API_KEY', 'fc_test');
    vi.stubEnv('CLORO_API_KEY', 'cloro_test');
    vi.stubEnv('WEB_RESEARCH_PROVIDERS', 'tavily,cloro,firecrawl');
    state.fetch
      .mockRejectedValueOnce(new Error('tavily down'))
      .mockResolvedValueOnce(
        ok({ result: { organicResults: [{ title: 'X', link: 'javascript:alert(1)' }, {}] } }),
      )
      .mockResolvedValueOnce(
        ok({
          data: { web: [...FIRECRAWL_RESULTS.data.web, { title: 'again', url: 'https://a' }] },
        }),
      );

    expect((await searchResults('q', PLACE)).map((r) => [r.title, r.url])).toEqual([
      ['A', 'https://a'],
      ['B', 'https://b'],
    ]);
  });

  it('is null, with nothing asked, when no provider is set up', async () => {
    vi.stubEnv('TAVILY_API_KEY', '');
    expect(serpProviderOrder()).toEqual([]);
    expect(await searchResults('q', PLACE)).toBeNull();
    expect(state.fetch).not.toHaveBeenCalled();
  });
});

describe('webResearch, its results not summed up', () => {
  it('goes on to the next provider', async () => {
    vi.stubEnv('TAVILY_API_KEY', 'tvly_test');
    vi.stubEnv('CLORO_API_KEY', 'cloro_test');
    vi.stubEnv('WEB_RESEARCH_PROVIDERS', 'tavily,cloro');
    state.generateText
      .mockResolvedValueOnce({ text: 'a query' })
      .mockRejectedValueOnce(new Error('model down'))
      .mockResolvedValueOnce({ text: 'the cloro synthesis' });
    state.fetch
      .mockResolvedValueOnce({ ok: true, json: async () => TAVILY_RESULTS })
      .mockResolvedValueOnce({ ok: true, json: async () => CLORO_RESULTS });

    expect(await webResearch('google/gemini-3-flash', 'research this')).toEqual({
      text: 'the cloro synthesis',
      searched: true,
      sources: 2,
    });
  });
});
