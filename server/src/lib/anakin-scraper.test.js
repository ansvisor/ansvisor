import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const log = vi.hoisted(() => ({ info: vi.fn(), debug: vi.fn(), warn: vi.fn(), error: vi.fn() }));
vi.mock('./logger.js', () => ({ logger: log, default: log }));

const {
  ANAKIN_ENGINES,
  answerPayload,
  buildTaskBody,
  parseScraperResponse,
  MAX_ENTITIES,
  MAX_FOLLOW_UPS,
  pollScraperResult,
  pollsPerMinute,
  rateLimiter,
  submitPromptTask,
  submitsPerMinute,
  wrongCountry,
} = await import('./anakin-scraper.js');

/**
 * Anakin's Wire API as an answer provider. The sample jobs follow Anakin's
 * docs (anakin.io/docs/geo-aeo): a finished job's answer sits at
 * `data.data`, beside `data.meta`.
 */
const job = (payload, extra = {}) => ({
  status: 'completed',
  credits_used: 2,
  execution_ms: 21000,
  data: { status: 'ok', data: payload, meta: { action_id: 'chatgpt', envelope_version: 1 } },
  ...extra,
});

const reply = (status, body) => ({
  ok: status >= 200 && status < 300,
  status,
  json: async () => body,
});

let fetchMock;
beforeEach(() => {
  vi.stubEnv('ANAKIN_API_KEY', 'test-key');
  vi.stubEnv('ANAKIN_SUBMIT_PER_MIN', '1000');
  vi.stubEnv('ANAKIN_POLL_PER_MIN', '1000');
  fetchMock = vi.fn();
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe('buildTaskBody', () => {
  it("asks ChatGPT with web search, the location's country and its US state", () => {
    expect(buildTaskBody('best crm', 'chatgpt-web', 'US-CA')).toEqual({
      action_id: 'chatgpt',
      params: { prompt: 'best crm', country: 'us', state: 'CA', web_search: true },
    });
  });

  it('asks in the US when the prompt has no location (Anakin defaults some to India)', () => {
    expect(buildTaskBody('q', 'google-aio', null).params.country).toBe('us');
    expect(buildTaskBody('q', 'chatgpt-web', 'DE').params).toEqual({
      prompt: 'q',
      country: 'de',
      web_search: true,
    });
  });

  it("gives AI Overviews the prompt as `query` and a state as Google's place name", () => {
    expect(buildTaskBody('q', 'google-aio', 'US-TX')).toEqual({
      action_id: 'google_ai_overview',
      params: { query: 'q', country: 'us', location: 'Texas,United States' },
    });
  });

  it('gives AI Mode a state or city as its place name, and a country alone none', () => {
    // A city task (locations.js CITY_SCRAPERS) reaches AI Mode: without
    // `location` it was answered country-wide and stored in the city's column.
    expect(buildTaskBody('q', 'google-aimode', 'US-TX')).toEqual({
      action_id: 'ai_mode',
      params: { prompt: 'q', country: 'us', location: 'Texas,United States' },
    });
    expect(buildTaskBody('q', 'google-aimode', 'TR~ISTANBUL').params).toEqual({
      prompt: 'q',
      country: 'tr',
      location: 'Istanbul,Istanbul,Turkiye',
    });
    expect(buildTaskBody('q', 'google-aimode', 'US').params).toEqual({
      prompt: 'q',
      country: 'us',
    });
  });

  it('runs the signed-in platforms on the account pool, outside params', () => {
    for (const id of ['perplexity-web', 'grok-web', 'claude-web', 'deepseek-web', 'copilot-app']) {
      const body = buildTaskBody('q', id, 'US');
      expect(body.use_account_pool).toBe(true);
      expect(body.params.use_account_pool).toBeUndefined();
    }
    for (const id of ['chatgpt-web', 'meta-ai-web', 'gemini-web', 'google-aimode', 'copilot-web']) {
      expect(buildTaskBody('q', id, 'US').use_account_pool).toBeUndefined();
    }
    expect(buildTaskBody('q', 'perplexity-web', 'US')).toEqual({
      action_id: 'pplx_prompt',
      params: { query: 'q', country: 'us' },
      use_account_pool: true,
    });
  });

  it('maps every platform to its action: Bing AI Mode stays copilot-web, ads on ChatGPT Ads', () => {
    const actions = Object.fromEntries(
      Object.keys(ANAKIN_ENGINES).map((id) => [id, buildTaskBody('q', id, 'US').action_id]),
    );
    expect(actions).toEqual({
      'chatgpt-web': 'chatgpt',
      'chatgpt-shopping': 'chatgpt',
      'google-aio': 'google_ai_overview',
      'google-aimode': 'ai_mode',
      'copilot-web': 'bing_copilot_search',
      'gemini-web': 'gemini_prompt',
      'perplexity-web': 'pplx_prompt',
      'grok-web': 'grok_prompt',
      'claude-web': 'ca_send_message',
      'deepseek-web': 'deepseek_prompt',
      'meta-ai-web': 'meta_prompt',
      'copilot-app': 'copilot_substrate_prompt',
      'naver-web': 'naver_prompt',
      'wenxin-web': 'wenxin_prompt',
      'chatgpt-ads': 'chatgpt',
    });
    expect(buildTaskBody('q', 'chatgpt-ads', 'US').params.ads).toBe(true);
    // Claude: the model claude.ai users get by default, never Anakin's Haiku default.
    expect(buildTaskBody('q', 'claude-web', 'US').params).toEqual({
      prompt: 'q',
      country: 'us',
      web_search: true,
      model: 'claude-sonnet-5-5',
      effort: 'low',
    });
    expect(buildTaskBody('q', 'chatgpt-web', 'US').params.ads).toBeUndefined();
  });

  it('sends Wenxin no country, and a webhook URL when given', () => {
    expect(buildTaskBody('q', 'wenxin-web', 'CN').params).toEqual({ prompt: 'q' });
    expect(buildTaskBody('q', 'gemini-web', 'US', { webhookUrl: 'https://x/cb' }).webhook_url).toBe(
      'https://x/cb',
    );
  });

  it('refuses a platform it has no action for', () => {
    expect(() => buildTaskBody('q', 'nope-web', 'US')).toThrow('Unknown scraper: nope-web');
  });
});

describe('submitPromptTask', () => {
  it('posts the task with the key and returns the job id', async () => {
    fetchMock.mockResolvedValueOnce(reply(202, { status: 'processing', job_id: 'job-1' }));
    expect(
      await submitPromptTask({
        promptText: 'q',
        scraperId: 'grok-web',
        region: 'US',
        legacy: true,
      }),
    ).toEqual({ taskId: 'job-1', scraperId: 'grok-web', legacy: false });
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('https://api.anakin.io/v1/wire/task');
    expect(init.headers['X-API-Key']).toBe('test-key');
    expect(JSON.parse(init.body)).toEqual({
      action_id: 'grok_prompt',
      params: { prompt: 'q', country: 'us' },
      use_account_pool: true,
    });
  });

  it('waits and tries again on a rate limit, which made no job', async () => {
    vi.useFakeTimers();
    fetchMock
      .mockResolvedValueOnce(reply(429, { error: 'rate_limit_exceeded' }))
      .mockResolvedValueOnce(reply(202, { job_id: 'job-2' }));
    const done = submitPromptTask({ promptText: 'q', scraperId: 'chatgpt-web', region: 'US' });
    await vi.advanceTimersByTimeAsync(5_000);
    expect((await done).taskId).toBe('job-2');
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('throws a refusal with its status and code (no credits)', async () => {
    fetchMock.mockResolvedValueOnce(
      reply(402, {
        status: 'error',
        error: { code: 'INSUFFICIENT_CREDITS', message: 'You need 2 credits.', balance: 0 },
      }),
    );
    await expect(
      submitPromptTask({ promptText: 'q', scraperId: 'chatgpt-web', region: 'US' }),
    ).rejects.toMatchObject({ status: 402, code: 'INSUFFICIENT_CREDITS' });
  });

  it('needs ANAKIN_API_KEY', async () => {
    vi.stubEnv('ANAKIN_API_KEY', '');
    await expect(
      submitPromptTask({ promptText: 'q', scraperId: 'chatgpt-web', region: 'US' }),
    ).rejects.toThrow('ANAKIN_API_KEY must be configured');
  });
});

describe('pollScraperResult', () => {
  it('polls until the job is done, then parses its answer', async () => {
    vi.useFakeTimers();
    fetchMock
      .mockResolvedValueOnce(reply(200, { status: 'processing', retry_after_ms: 2000 }))
      .mockResolvedValueOnce(
        reply(200, job({ answer_text_markdown: 'Acme leads.', citations: [] })),
      );
    const done = pollScraperResult('job-1', 'chatgpt-web', { pollIntervalMs: 1000 });
    await vi.advanceTimersByTimeAsync(2_000);
    expect((await done).text).toBe('Acme leads.');
    expect(fetchMock.mock.calls[0][0]).toBe('https://api.anakin.io/v1/wire/jobs/job-1');
  });

  it('marks a failed job as failed at Anakin', async () => {
    fetchMock.mockResolvedValueOnce(
      reply(200, { status: 'failed', error: { code: 'EXECUTION_FAILED', message: 'boom' } }),
    );
    await expect(pollScraperResult('job-9', 'grok-web')).rejects.toMatchObject({
      taskFailed: true,
      message: 'Anakin task job-9 failed: boom',
    });
  });

  it('gives up after the wait', async () => {
    vi.useFakeTimers();
    fetchMock.mockResolvedValue(reply(200, { status: 'processing' }));
    const done = pollScraperResult('job-1', 'gemini-web', { maxWaitMs: 25_000 });
    const failed = expect(done).rejects.toThrow('timed out after 25s');
    await vi.advanceTimersByTimeAsync(30_000);
    await failed;
  });
});

describe('Gemini answering from another country', () => {
  const gemini = (country, extra = {}) =>
    job({ answer_text_markdown: 'Acme leads.', citations: [], country, ...extra });

  it('says where it answered from when that is not the asked country', () => {
    expect(wrongCountry({ country: 'us' }, 'IS')).toEqual({ asked: 'IS', got: 'US' });
    expect(wrongCountry({ country: 'tr' }, 'TR')).toBeNull();
    // A US state is asked from the US: a US answer is right.
    expect(wrongCountry({ country: 'us' }, 'US-TX')).toBeNull();
    expect(wrongCountry({ country: 'gb' }, 'UK')).toBeNull();
    // No region is the US; no country back says nothing.
    expect(wrongCountry({ country: 'us' }, null)).toBeNull();
    expect(wrongCountry({}, 'IS')).toBeNull();
    expect(wrongCountry({ country: '' }, 'IS')).toBeNull();
  });

  it('stores no Gemini answer that came from elsewhere, and keeps one that did not', () => {
    expect(() =>
      parseScraperResponse(gemini('us', { detected_location: 'Oklahoma, USA' }), 'gemini-web', {
        region: 'MD',
      }),
    ).toThrow('Gemini did not answer from MD: it answered from US');
    expect(parseScraperResponse(gemini('md'), 'gemini-web', { region: 'MD' }).text).toBe(
      'Acme leads.',
    );
    // Without the asked place (an older caller), nothing is checked.
    expect(parseScraperResponse(gemini('us'), 'gemini-web').text).toBe('Acme leads.');
  });

  it('checks Gemini only', () => {
    expect(parseScraperResponse(gemini('us'), 'chatgpt-web', { region: 'MD' }).text).toBe(
      'Acme leads.',
    );
  });

  it('is checked while polling, with the region the run asked', async () => {
    fetchMock.mockResolvedValueOnce(reply(200, gemini('us')));
    await expect(pollScraperResult('job-1', 'gemini-web', { region: 'KE' })).rejects.toThrow(
      'Gemini did not answer from KE',
    );
  });
});

describe('parseScraperResponse', () => {
  it('reads ChatGPT: markdown, cited sources in order, its searches', () => {
    const answer = parseScraperResponse(
      job({
        answer_text: 'Acme leads.',
        answer_text_markdown: '**Acme** leads.',
        model: 'gpt-5',
        citations: [
          { ref: 2, url: 'https://b.example', title: 'B', position: 2, cited: true },
          { ref: 1, url: 'https://a.example', title: 'A', position: 1, cited: true },
          { ref: 3, url: 'https://read.example', title: 'Read only', position: 3, cited: false },
        ],
        web_search_queries: ['best crm 2026', 'crm pricing;crm reviews'],
      }),
      'chatgpt-web',
    );
    expect(answer).toEqual({
      text: '**Acme** leads.',
      citations: [
        { url: 'https://a.example', title: 'A', startIndex: 0, endIndex: 50 },
        { url: 'https://b.example', title: 'B', startIndex: 100, endIndex: 150 },
      ],
      model: 'gpt-5',
      entities: [],
      shopping_cards: [],
      search_queries: [
        { query: 'best crm 2026', source_platform: 'chatgpt-web' },
        { query: 'crm pricing', source_platform: 'chatgpt-web' },
        { query: 'crm reviews', source_platform: 'chatgpt-web' },
      ],
      follow_up_questions: [],
    });
  });

  it('keeps the entities an answer names, from its list and its text tags, each once', () => {
    const answer = parseScraperResponse(
      job({
        answer_text_markdown:
          'Use <Entity category="software" value="Tesseract" disambig="Open-source OCR engine"/> ' +
          'or <Entity category="company" value="Acme" disambig="CRM vendor"/>.',
        entities: [
          { name: 'Acme', type: 'company', website_url: 'https://acme.example', description: null },
          { name: '  ', type: 'company' },
          'not an entity',
        ],
      }),
      'chatgpt-web',
    );
    expect(answer.text).toBe('Use Tesseract or Acme.');
    expect(answer.entities).toEqual([
      // The list's entry first, its missing description filled from the tag.
      {
        name: 'Acme',
        type: 'company',
        website_url: 'https://acme.example',
        description: 'CRM vendor',
      },
      {
        name: 'Tesseract',
        type: 'software',
        website_url: null,
        description: 'Open-source OCR engine',
      },
    ]);
  });

  it('keeps at most MAX_ENTITIES entities, and none from an answer without any', () => {
    const entities = Array.from({ length: 60 }, (_, i) => ({ name: `Entity ${i}` }));
    expect(
      parseScraperResponse(job({ answer_text: 'x', entities }), 'gemini-web').entities,
    ).toHaveLength(MAX_ENTITIES);
    expect(parseScraperResponse(job({ answer_text: 'x' }), 'gemini-web').entities).toEqual([]);
  });

  it("keeps ChatGPT's suggested follow-up questions: their text, each once, not other platforms'", () => {
    const payload = {
      answer_text: 'x',
      follow_up_questions: [
        'Would you like me to compare these tools?',
        { text: 'Want a  checklist for setup?' },
        'would you like me to compare these tools?',
        '',
        42,
      ],
      follow_up_forms: [
        { questions: [{ question: 'Which budget fits your team?', type: 'single_choice' }] },
        { label: 'What platform do you use?', type: 'text' },
      ],
    };
    expect(parseScraperResponse(job(payload), 'chatgpt-web').follow_up_questions).toEqual([
      'Would you like me to compare these tools?',
      'Want a checklist for setup?',
      'Which budget fits your team?',
      'What platform do you use?',
    ]);
    expect(parseScraperResponse(job(payload), 'gemini-web').follow_up_questions).toEqual([]);
  });

  it('keeps at most MAX_FOLLOW_UPS follow-ups, and none too long to be a question', () => {
    const many = Array.from({ length: 15 }, (_, i) => `Question number ${i}?`);
    const answer = parseScraperResponse(
      job({ answer_text: 'x', follow_up_questions: ['y'.repeat(301), ...many] }),
      'chatgpt-web',
    );
    expect(answer.follow_up_questions).toEqual(many.slice(0, MAX_FOLLOW_UPS));
  });

  it("keeps ChatGPT Shopping's product cards raw on the answer", () => {
    const shopping = [{ title: 'Kettle', price: '$40', url: 'https://acme.example/k' }];
    expect(
      parseScraperResponse(job({ answer_text: 'x', shopping }), 'chatgpt-shopping').shopping_cards,
    ).toEqual(shopping);
    expect(
      parseScraperResponse(job({ answer_text: 'x', shopping }), 'gemini-web').shopping_cards,
    ).toEqual([]);
  });

  it("reads AI Overviews' overview and sources, and no overview as no answer", () => {
    const answer = parseScraperResponse(
      job({
        overview_text: 'Acme leads.',
        overview_markdown: 'Acme **leads**.',
        sources: [{ url: 'https://a.example', title: 'A', domain: 'a.example' }],
      }),
      'google-aio',
    );
    expect(answer).toMatchObject({
      text: 'Acme **leads**.',
      citations: [{ url: 'https://a.example', title: 'A' }],
      model: 'google-aio',
    });
    expect(() => parseScraperResponse(job({ overview_text: null }), 'google-aio')).toThrow(
      'Google did not return an AI Overview for this query',
    );
  });

  it("reads Perplexity's plain answer and Bing AI Mode as copilot-web", () => {
    expect(
      parseScraperResponse(
        job({
          query: 'q',
          answer_text: 'Acme [1].',
          citations: [{ title: 'A', url: 'https://a.example', position: 1, snippet: '' }],
        }),
        'perplexity-web',
      ),
    ).toMatchObject({ text: 'Acme [1].', citations: [{ url: 'https://a.example' }] });
    expect(parseScraperResponse(job({ answer_text: 'x' }), 'copilot-web').model).toBe(
      'copilot-web',
    );
  });

  it('takes references when a platform gives no citations, and a lone search', () => {
    const answer = parseScraperResponse(
      job({
        answer_text: 'x',
        citations: [],
        references: [{ url: 'https://r.example', title: 'R', domain: 'r.example' }],
        web_search_query: 'best crm',
      }),
      'gemini-web',
    );
    expect(answer.citations).toEqual([
      { url: 'https://r.example', title: 'R', startIndex: 0, endIndex: 50 },
    ]);
    expect(answer.search_queries).toEqual([{ query: 'best crm', source_platform: 'gemini-web' }]);
  });

  it("reads Claude's answer from `text`, a level deeper than the other platforms", () => {
    const claude = {
      status: 'completed',
      credits_used: 10,
      data: {
        status: 'ok',
        data: {
          text: 'Acme leads.',
          model: 'claude-sonnet',
          citations: [{ title: 'A', url: 'https://a.example', start_index: 0, end_index: 4 }],
        },
        meta: { action_id: 'ca_send_message' },
      },
    };
    expect(parseScraperResponse(claude, 'claude-web')).toMatchObject({
      text: 'Acme leads.',
      citations: [{ url: 'https://a.example', title: 'A' }],
      model: 'claude-sonnet',
    });
  });

  it("reads the Copilot app's titled search results and its searches", () => {
    const answer = parseScraperResponse(
      job({
        answer_text: 'Acme leads.',
        sources: ['https://a.example'],
        search_results: [{ url: 'https://a.example', title: 'A', snippet: 's', type: 'web' }],
        search_queries: ['best crm'],
      }),
      'copilot-app',
    );
    expect(answer.citations).toEqual([
      { url: 'https://a.example', title: 'A', startIndex: 0, endIndex: 50 },
    ]);
    expect(answer.search_queries).toEqual([{ query: 'best crm', source_platform: 'copilot-app' }]);
  });

  it('treats Naver without an AI Briefing as no answer', () => {
    expect(() =>
      parseScraperResponse(job({ aib_available: false, answer_text: '' }), 'naver-web'),
    ).toThrow('Naver did not return an AI Briefing');
  });

  it('finds the answer at data.data, at data, or in a webhook result', () => {
    const payload = { answer_text: 'here' };
    expect(answerPayload(job(payload))).toBe(payload);
    expect(answerPayload({ status: 'completed', data: payload })).toBe(payload);
    expect(answerPayload({ result: job(payload) })).toBe(payload);
  });
});

describe('the limits a minute', () => {
  it("send 100 tasks and 600 polls a minute when unset: room below Anakin's 200 and 1,000", () => {
    vi.stubEnv('ANAKIN_SUBMIT_PER_MIN', '');
    vi.stubEnv('ANAKIN_POLL_PER_MIN', '');
    expect([submitsPerMinute(), pollsPerMinute()]).toEqual([100, 600]);
  });

  it("follow the account's own limits when set, and ignore a value that isn't one", () => {
    vi.stubEnv('ANAKIN_SUBMIT_PER_MIN', '20');
    vi.stubEnv('ANAKIN_POLL_PER_MIN', 'lots');
    expect([submitsPerMinute(), pollsPerMinute()]).toEqual([20, 600]);
  });
});

describe('rateLimiter', () => {
  it('lets `limit` calls a minute through and holds the next until a slot frees', async () => {
    let now = 0;
    const waits = [];
    const turn = rateLimiter(() => 2, {
      now: () => now,
      wait: async (ms) => {
        waits.push(ms);
        now += ms;
      },
    });
    await turn();
    now = 10_000;
    await turn();
    await turn();
    expect(waits).toEqual([50_000]);
    expect(now).toBe(60_000);
  });

  /** One call a minute; `calls` are asked at once while the minute is used. */
  async function order(calls) {
    let now = 0;
    const turn = rateLimiter(() => 1, {
      now: () => now,
      wait: async (ms) => {
        now += ms;
      },
    });
    await turn();
    const served = [];
    await Promise.all(calls.map(([name, lane]) => turn(lane).then(() => served.push(name))));
    return served;
  }

  it("lets runs take turns, so one that queued many tasks doesn't hold back the next", async () => {
    const big = { key: 'big-run' };
    const small = { key: 'new-run' };
    expect(
      await order([
        ['big 1', big],
        ['big 2', big],
        ['big 3', big],
        ['big 4', big],
        ['small 1', small],
        ['small 2', small],
      ]),
    ).toEqual(['big 1', 'small 1', 'big 2', 'small 2', 'big 3', 'big 4']);
  });

  it('sends the first run after a payment before every other waiting task', async () => {
    const night = { key: 'night' };
    const first = { priority: true, key: 'first' };
    expect(
      await order([
        ['night 1', night],
        ['night 2', night],
        ['first 1', first],
        ['first 2', first],
        ['night 3', night],
      ]),
    ).toEqual(['first 1', 'first 2', 'night 1', 'night 2', 'night 3']);
  });

  it('keeps the order asked for calls with no lane', async () => {
    expect(await order([['a'], ['b'], ['c']])).toEqual(['a', 'b', 'c']);
  });
});
