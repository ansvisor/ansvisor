// Checks the Tableau connector's logic (connector/lib/ansvisor.mjs) without
// Tableau: each API response → table mapping, against the examples in
// docs/api-reference/metrics.mdx and the schemas in openapi.yaml; the
// requests against the spec's paths and parameters; the date window; the
// 429 retry; and that no file holds an API key.
//
// Run: node --test integrations/tableau/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  DEFAULT_BASE_URL,
  FALLBACK_RETRY_SECONDS,
  SOURCES,
  TABLES,
  checkApiKey,
  dateWindow,
  handlerInputs,
  mapResponse,
  normalizeBaseUrl,
  requestUrl,
  retryAfterSeconds,
  statusOf,
  withRetry,
} from './connector/lib/ansvisor.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..', '..');
const spec = readFileSync(join(root, 'docs', 'api-reference', 'openapi.yaml'), 'utf8');
const metricsDoc = readFileSync(join(root, 'docs', 'api-reference', 'metrics.mdx'), 'utf8');

const NOW = new Date('2026-06-30T12:00:00Z');
const BRAND = '6f1c2a9e-1d2b-4c3d-8e9f-0a1b2c3d4e5f';
const settings = (source, extra = {}) => ({
  source,
  baseUrl: DEFAULT_BASE_URL,
  brandId: BRAND,
  brandName: 'Acme',
  dateFrom: '2026-06-01',
  dateTo: '2026-06-30',
  ...extra,
});

/** The first ```json block after a heading of metrics.mdx. */
function docExample(heading) {
  const start = metricsDoc.indexOf(heading);
  assert.ok(start >= 0, `metrics.mdx: no "${heading}"`);
  const block = metricsDoc.slice(start).match(/```json\n([\s\S]*?)```/);
  assert.ok(block, `metrics.mdx: no JSON example under "${heading}"`);
  return JSON.parse(block[1]);
}

/** The spec's GET paths → their query parameter names. */
function specPaths() {
  const lines = spec.split('\n');
  const shared = {};
  let inShared = false;
  let current = null;
  for (const line of lines) {
    if (/^  parameters:$/.test(line)) inShared = true;
    else if (/^  \S/.test(line)) inShared = false;
    if (!inShared) continue;
    const key = line.match(/^    (\w+):$/);
    if (key) current = key[1];
    const name = line.match(/^      name: (\S+)$/);
    if (current && name) shared[current] = name[1];
  }
  const paths = {};
  let path = null;
  for (const line of lines) {
    const p = line.match(/^  (\/api\/v1\/[\w-]+):$/);
    if (p) {
      path = p[1];
      paths[path] = new Set();
      continue;
    }
    if (/^\S/.test(line)) path = null;
    if (!path) continue;
    const name = line.match(/^ {8}- name: (\S+)$/);
    if (name) paths[path].add(name[1]);
    const ref = line.match(/^ {8}- \$ref: "#\/components\/parameters\/(\w+)"$/);
    if (ref) paths[path].add(shared[ref[1]]);
  }
  return paths;
}

/** The text of one schema under components.schemas. */
function specSchema(name) {
  const start = spec.indexOf(`\n    ${name}:\n`);
  assert.ok(start >= 0, `openapi.yaml: no schema ${name}`);
  const rest = spec.slice(start + 1);
  const end = rest.slice(1).search(/\n {4}\w+:\n/);
  return end < 0 ? rest : rest.slice(0, end + 1);
}

const competitorComparison = {
  brand: {
    id: BRAND,
    name: 'Acme',
    avg_visibility_score: 47,
    total_mentions: 60,
    total_citations: 18,
    appearance_count: 40,
    visible_prompts: 12,
    prompt_count: 20,
    visibility_rate_pct: 60,
    ai_visibility_score: 31.2,
  },
  competitors: [
    {
      competitor_id: '11111111-2222-4333-8444-555555555555',
      name: 'Globex',
      avg_visibility_score: 52,
      total_mentions: 30,
      total_citations: 9,
      appearance_count: 22,
      visible_prompts: 9,
      visibility_rate_pct: 45,
      prompt_count: 20,
      ai_visibility_score: 24.5,
      type: 'Direct',
    },
    {
      competitor_id: '66666666-7777-4888-9999-000000000000',
      name: 'Initech',
      avg_visibility_score: 0,
      total_mentions: 10,
      total_citations: 0,
      appearance_count: 5,
      visible_prompts: 2,
      visibility_rate_pct: 10,
      prompt_count: 20,
      ai_visibility_score: null,
      type: null,
    },
  ],
  share_of_voice: {
    overall_sov_pct: 60,
    total_brand_mentions: 60,
    total_competitor_mentions: 40,
    by_platform: [
      {
        model_used: 'gpt-4o',
        platform: 'chatgpt',
        brand_mentions: 40,
        competitor_mentions: 10,
        sov_pct: 80,
      },
      {
        model_used: null,
        platform: 'google-ai-overview',
        brand_mentions: 20,
        competitor_mentions: 30,
        sov_pct: 40,
      },
    ],
  },
};

const citations = {
  totals: {
    domains: 2,
    urls: 3,
    citations: 25,
    results_with_citations: 14,
    avg_citations_per_result: 1.8,
    citation_position: {
      avg: 2.1,
      previous: null,
      change: null,
      cited_answers: 6,
      by_platform: [],
    },
  },
  source_type_breakdown: [{ category: 'you', count: 15, pct: 60 }],
  top_domains: [
    {
      domain: 'acme.com',
      category: 'you',
      total_citations: 15,
      results_citing: 9,
      usage_pct: 64.3,
      models: ['chatgpt', 'perplexity'],
      article_types: [{ type: 'product', count: 4 }],
    },
    {
      domain: 'reddit.com',
      category: 'forum',
      total_citations: 10,
      results_citing: 6,
      usage_pct: 42.9,
      models: [],
      article_types: [],
    },
  ],
  top_urls: [],
};

function assertRowsMatchColumns(tables) {
  for (const table of tables) {
    const ids = table.columns.map((c) => c.id).sort();
    for (const row of table.rows)
      assert.deepEqual(Object.keys(row).sort(), ids, `${table.id}: row keys`);
  }
}

test('daily visibility: the visibility-trend example in metrics.mdx becomes one row a day', () => {
  const example = docExample('### Visibility trend');
  const [table] = mapResponse(settings('visibility_trend'), example, NOW);
  assert.equal(table.name, 'Daily visibility');
  assert.deepEqual(table.rows, [
    {
      brand_id: BRAND,
      brand_name: 'Acme',
      date: '2026-06-01',
      ai_visibility_score: 21.4,
      answers: 24,
      total_mentions: 31,
      total_citations: 12,
    },
  ]);
  assertRowsMatchColumns([table]);
});

test('daily visibility: a day without a score keeps null, not 0', () => {
  const [table] = mapResponse(
    settings('visibility_trend'),
    {
      granularity: 'day',
      buckets: [
        {
          date: '2026-06-02',
          result_count: 0,
          total_mentions: 0,
          total_citations: 0,
          ai_visibility_score: null,
        },
      ],
    },
    NOW,
  );
  assert.equal(table.rows[0].ai_visibility_score, null);
  assert.equal(table.rows[0].answers, 0);
});

test('competitor comparison: brand row first, then each competitor, with shares of mentions', () => {
  const [comparison, byPlatform] = mapResponse(
    settings('competitor_comparison'),
    competitorComparison,
    NOW,
  );
  assert.equal(comparison.name, 'Competitor comparison');
  assert.deepEqual(
    comparison.rows.map((r) => [r.name, r.is_brand, r.share_of_mentions_pct, r.overall_sov_pct]),
    [
      ['Acme', true, 60, 60],
      ['Globex', false, 30, null],
      ['Initech', false, 10, null],
    ],
  );
  const brandRow = comparison.rows[0];
  assert.equal(brandRow.competitor_id, null);
  assert.equal(brandRow.ai_visibility_score, 31.2);
  assert.equal(brandRow.prompt_count, 20);
  assert.equal(brandRow.date_from, '2026-06-01');
  assert.equal(brandRow.date_to, '2026-06-30');
  assert.equal(comparison.rows[1].competitor_type, 'Direct');
  assert.equal(comparison.rows[2].ai_visibility_score, null);

  assert.equal(byPlatform.name, 'Share of voice by platform');
  assert.deepEqual(
    byPlatform.rows.map((r) => [
      r.platform,
      r.model_used,
      r.brand_mentions,
      r.competitor_mentions,
      r.sov_pct,
    ]),
    [
      ['chatgpt', 'gpt-4o', 40, 10, 80],
      ['google-ai-overview', null, 20, 30, 40],
    ],
  );
  assertRowsMatchColumns([comparison, byPlatform]);
});

test('competitor comparison: no mentions at all gives no share, not a division by zero', () => {
  const empty = {
    brand: { ...competitorComparison.brand, total_mentions: 0 },
    competitors: [],
    share_of_voice: {
      overall_sov_pct: 0,
      total_brand_mentions: 0,
      total_competitor_mentions: 0,
      by_platform: [],
    },
  };
  const [comparison, byPlatform] = mapResponse(settings('competitor_comparison'), empty, NOW);
  assert.equal(comparison.rows.length, 1);
  assert.equal(comparison.rows[0].share_of_mentions_pct, null);
  assert.equal(byPlatform.rows.length, 0);
});

test('citations by domain: one row per top domain, platforms joined', () => {
  const [table] = mapResponse(settings('citations'), citations, NOW);
  assert.equal(table.name, 'Citations by domain');
  assert.deepEqual(
    table.rows.map((r) => [
      r.domain,
      r.category,
      r.total_citations,
      r.results_citing,
      r.usage_pct,
      r.models,
    ]),
    [
      ['acme.com', 'you', 15, 9, 64.3, 'chatgpt, perplexity'],
      ['reddit.com', 'forum', 10, 6, 42.9, ''],
    ],
  );
  assertRowsMatchColumns([table]);
});

test('every field the mapping reads is a property of the response schema in openapi.yaml', () => {
  const read = {
    VisibilityTrend: [
      'date',
      'ai_visibility_score',
      'result_count',
      'total_mentions',
      'total_citations',
    ],
    CompetitorComparison: [
      'brand',
      'competitors',
      'share_of_voice',
      'name',
      'competitor_id',
      'type',
      'ai_visibility_score',
      'total_mentions',
      'total_citations',
      'appearance_count',
      'visible_prompts',
      'prompt_count',
      'overall_sov_pct',
      'by_platform',
      'platform',
      'model_used',
      'brand_mentions',
      'competitor_mentions',
      'sov_pct',
    ],
    CitationsOverview: [
      'top_domains',
      'domain',
      'category',
      'total_citations',
      'results_citing',
      'usage_pct',
      'models',
    ],
  };
  for (const [schema, fields] of Object.entries(read)) {
    const text = specSchema(schema);
    for (const field of fields) {
      assert.match(text, new RegExp(`\\n\\s+${field}:\\n`), `${schema} has no property ${field}`);
    }
  }
});

test('every request uses a spec path and only parameters that path accepts', () => {
  const paths = specPaths();
  for (const source of Object.keys(SOURCES)) {
    const url = new URL(requestUrl(settings(source), NOW));
    assert.ok(paths[url.pathname], `${source}: ${url.pathname} is not in openapi.yaml`);
    for (const name of url.searchParams.keys()) {
      assert.ok(
        paths[url.pathname].has(name),
        `${source}: ${url.pathname} does not accept ${name}`,
      );
    }
    assert.equal(url.searchParams.get('brand_id'), BRAND);
    assert.equal(url.searchParams.get('date_from'), '2026-06-01');
    assert.equal(url.searchParams.get('date_to'), '2026-06-30');
  }
  assert.ok(paths['/api/v1/brands'], 'the brand picker reads /api/v1/brands');
  const trend = new URL(requestUrl(settings('visibility_trend'), NOW));
  assert.equal(trend.searchParams.get('granularity'), 'day');
  const cites = new URL(requestUrl(settings('citations'), NOW));
  assert.equal(cites.searchParams.get('limit'), '200');
});

test('every source fills tables that exist, and every table is filled once', () => {
  const filled = Object.values(SOURCES).flatMap((s) => s.tables);
  assert.deepEqual([...filled].sort(), Object.keys(TABLES).sort());
  const types = new Set(['string', 'int', 'float', 'bool', 'date']);
  for (const [id, table] of Object.entries(TABLES)) {
    const ids = table.columns.map((c) => c.id);
    assert.equal(new Set(ids).size, ids.length, `${id}: duplicate column`);
    for (const c of table.columns) assert.ok(types.has(c.dataType), `${id}.${c.id}: ${c.dataType}`);
  }
});

test('date window: last N days ending today (UTC), or a fixed range', () => {
  assert.deepEqual(dateWindow({ days: 7 }, NOW), {
    date_from: '2026-06-24',
    date_to: '2026-06-30',
  });
  assert.deepEqual(dateWindow({ days: 1 }, NOW), {
    date_from: '2026-06-30',
    date_to: '2026-06-30',
  });
  assert.deepEqual(dateWindow({}, NOW), { date_from: '2026-04-02', date_to: '2026-06-30' });
  assert.deepEqual(dateWindow({ dateFrom: '2026-01-01', dateTo: '2026-01-31' }, NOW), {
    date_from: '2026-01-01',
    date_to: '2026-01-31',
  });
  assert.throws(() => dateWindow({ days: 0 }, NOW), /whole number/);
  assert.throws(() => dateWindow({ days: 2.5 }, NOW), /whole number/);
  assert.throws(() => dateWindow({ dateFrom: '2026-02-01', dateTo: '2026-01-01' }, NOW), /after/);
  assert.throws(
    () => dateWindow({ dateFrom: '1/2/2026', dateTo: '2026-01-31' }, NOW),
    /YYYY-MM-DD/,
  );
});

test('address and key checks', () => {
  assert.equal(normalizeBaseUrl(''), DEFAULT_BASE_URL);
  assert.equal(normalizeBaseUrl(' https://ansvisor.example.com/ '), 'https://ansvisor.example.com');
  assert.throws(() => normalizeBaseUrl('ftp://example.com'), /http/);
  assert.throws(() => normalizeBaseUrl('not a url'), /Not a web address/);
  assert.equal(checkApiKey(' ans_abc '), 'ans_abc');
  assert.throws(() => checkApiKey(''), /Enter your/);
  assert.throws(() => checkApiKey('ans_oat_abc'), /Not an Ansvisor API key/);
  assert.throws(() => checkApiKey('sk-123'), /Not an Ansvisor API key/);
});

test('handler inputs: one per source, no key, and the moving window kept as days', () => {
  const inputs = handlerInputs({
    baseUrl: 'https://app.ansvisor.com/',
    brandId: BRAND,
    brandName: 'Acme',
    days: 30,
  });
  assert.deepEqual(
    inputs.map((i) => i.data.source),
    Object.keys(SOURCES),
  );
  for (const input of inputs) {
    assert.equal(input.fetcher, 'AnsvisorFetcher');
    assert.equal(input.parser, 'AnsvisorParser');
    assert.deepEqual(input.data, {
      source: input.data.source,
      baseUrl: 'https://app.ansvisor.com',
      brandId: BRAND,
      brandName: 'Acme',
      days: 30,
    });
  }
  assert.ok(!JSON.stringify(inputs).includes('ans_'));
  assert.throws(() => handlerInputs({ brandId: '' }), /Pick a brand/);
  assert.throws(() => handlerInputs({ brandId: BRAND, days: 0 }), /whole number/);
});

test('429: waits for Retry-After (or a minute) and tries again, up to 3 times', async () => {
  const waits = [];
  const sleep = async (s) => waits.push(s);
  let calls = 0;
  const flaky = async () => {
    calls++;
    if (calls < 3)
      throw new Error(
        'fetchJson: unexpected response. [status]: 429, [statusText]: Too Many Requests',
      );
    return { ok: true };
  };
  assert.deepEqual(await withRetry(flaky, { sleep }), { ok: true });
  assert.equal(calls, 3);
  assert.deepEqual(waits, [FALLBACK_RETRY_SECONDS, FALLBACK_RETRY_SECONDS]);

  waits.length = 0;
  const limited = Object.assign(new Error('rate limited'), { status: 429, retryAfter: '7' });
  await assert.rejects(
    withRetry(
      async () => {
        throw limited;
      },
      { sleep, retryAfter: (e) => e.retryAfter },
    ),
    /too many requests \(429\)/,
  );
  assert.deepEqual(waits, [7, 7, 7]);
});

test('other errors are not retried and read plainly', async () => {
  const sleep = async () => assert.fail('must not wait');
  await assert.rejects(
    withRetry(
      async () => {
        throw new Error(
          'fetchJson: unexpected response. [status]: 401, [statusText]: Unauthorized',
        );
      },
      { sleep },
    ),
    /API key was refused \(401\)/,
  );
  await assert.rejects(
    withRetry(
      async () => {
        throw new Error('fetchJson: unexpected response. [status]: 503, [statusText]: x');
      },
      { sleep },
    ),
    /answered 503/,
  );
  await assert.rejects(
    withRetry(
      async () => {
        throw new Error('network down');
      },
      { sleep },
    ),
    /network down/,
  );
  assert.equal(statusOf(new Error('[status]: 404, x')), 404);
  assert.equal(statusOf({ status: 500 }), 500);
  assert.equal(statusOf(new Error('nope')), null);
  assert.equal(retryAfterSeconds('12'), 12);
  assert.equal(retryAfterSeconds(undefined), FALLBACK_RETRY_SECONDS);
  assert.equal(
    retryAfterSeconds('Wed, 01 Jul 2026 00:00:30 GMT', Date.parse('2026-07-01T00:00:00Z')),
    30,
  );
});

test('connector.json: read-only, custom auth, Ansvisor only', () => {
  const manifest = JSON.parse(readFileSync(join(here, 'connector', 'connector.json'), 'utf8'));
  assert.equal(manifest.auth.type, 'custom');
  assert.deepEqual(manifest.permission.api, { 'https://app.ansvisor.com/': ['GET'] });
});

test('the app puts the key in secrets, never in handler inputs', () => {
  const app = readFileSync(join(here, 'connector', 'app', 'index.js'), 'utf8');
  assert.match(app, /connector\.secrets = \{ api_key: /);
  const fetcher = readFileSync(join(here, 'connector', 'handlers', 'AnsvisorFetcher.js'), 'utf8');
  assert.match(fetcher, /secrets\?\.api_key/);
});

test('no file holds an API key', () => {
  const walk = (dir) =>
    readdirSync(dir).flatMap((name) => {
      const path = join(dir, name);
      return statSync(path).isDirectory() ? walk(path) : [path];
    });
  for (const file of walk(here)) {
    const text = readFileSync(file, 'utf8');
    assert.doesNotMatch(
      text,
      /ans_(?!oat_)[A-Za-z0-9]{12,}/,
      `${relative(root, file)} holds something like a key`,
    );
  }
});
