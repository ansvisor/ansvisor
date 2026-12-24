import assert from 'node:assert/strict';
import { mkdtemp, rm, stat, writeFile, mkdir, chmod } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { EXIT_API_ERROR, EXIT_OK, EXIT_USAGE, parseCommandArgs, redact, run } from './cli.js';
import { configPath } from './config.js';

const KEY = 'ans_test_0123456789abcdef';
const BRAND = '11111111-2222-4333-8444-555555555555';
const isWindows = process.platform === 'win32';

let dir;

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'ansvisor-cli-'));
});

afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

function jsonResponse(body, status = 200, headers = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', ...headers },
  });
}

/** A fake fetch that answers from `responses` in order and records each call. */
function fakeFetch(...responses) {
  const calls = [];
  const fn = async (url, init) => {
    calls.push({ url: new URL(url), headers: init?.headers ?? {} });
    const next = responses.shift();
    if (next instanceof Error) throw next;
    if (!next) throw new Error('unexpected request');
    return typeof next === 'function' ? next() : next;
  };
  fn.calls = calls;
  return fn;
}

function sink() {
  const s = { text: '', write: (chunk) => ((s.text += chunk), true) };
  return s;
}

async function cli(argv, { env = {}, fetch = fakeFetch(), stdin } = {}) {
  const stdout = sink();
  const stderr = sink();
  const code = await run(argv, {
    env: { ANSVISOR_CONFIG_DIR: join(dir, 'ansvisor'), ...env },
    fetch,
    stdout,
    stderr,
    stdin: stdin ?? Readable.from([]),
    sleep: async () => {},
  });
  return { code, stdout: stdout.text, stderr: stderr.text, fetch };
}

const withKey = { ANSVISOR_API_KEY: KEY };

describe('argument parsing', () => {
  it('prints help and exits 0 with --help', async () => {
    const r = await cli(['--help']);
    assert.equal(r.code, EXIT_OK);
    assert.match(r.stdout, /Usage: ansvisor <command>/);
    assert.match(r.stdout, /answers/);
  });

  it('exits 2 without a command', async () => {
    const r = await cli([]);
    assert.equal(r.code, EXIT_USAGE);
    assert.match(r.stderr, /Usage/);
  });

  it('exits 2 on an unknown command', async () => {
    const r = await cli(['nope'], { env: withKey });
    assert.equal(r.code, EXIT_USAGE);
    assert.match(r.stderr, /Unknown command "nope"/);
  });

  it('exits 2 on an unknown option without calling the API', async () => {
    const r = await cli(['brands', '--nope'], { env: withKey });
    assert.equal(r.code, EXIT_USAGE);
    assert.equal(r.fetch.calls.length, 0);
  });

  it('requires --brand', async () => {
    const r = await cli(['visibility'], { env: withKey });
    assert.equal(r.code, EXIT_USAGE);
    assert.match(r.stderr, /--brand <id> is required/);
    assert.equal(r.fetch.calls.length, 0);
  });

  it('checks dates, ids, limits and source filters', async () => {
    const cases = [
      ['visibility', '--brand', BRAND, '--from', '2026/01/01'],
      ['visibility', '--brand', 'not-a-uuid'],
      ['citations', '--brand', BRAND, '--limit', '500'],
      ['citations', '--brand', BRAND, '--limit', '1.5'],
      ['citations', '--brand', BRAND, '--source', 'mine'],
      ['competitors', '--brand', BRAND, '--topic', 'x'],
      ['answers', '--brand', BRAND, '--limit', '501'],
      ['answers', '--brand', BRAND, '--to', 'yesterday'],
    ];
    for (const argv of cases) {
      const r = await cli(argv, { env: withKey });
      assert.equal(r.code, EXIT_USAGE, argv.join(' '));
      assert.equal(r.fetch.calls.length, 0, argv.join(' '));
    }
  });

  it('allows jsonl only on answers, and not together with --json', async () => {
    assert.equal((await cli(['brands', '--format', 'jsonl'], { env: withKey })).code, EXIT_USAGE);
    assert.equal(
      (await cli(['answers', '--brand', BRAND, '--json', '--format', 'jsonl'], { env: withKey }))
        .code,
      EXIT_USAGE,
    );
  });

  it('turns --json into the json format', () => {
    const command = { options: {} };
    assert.equal(parseCommandArgs(command, ['--json']).format, 'json');
    assert.equal(parseCommandArgs(command, []).format, 'table');
  });

  it('exits 2 when no key is saved or set', async () => {
    const r = await cli(['brands']);
    assert.equal(r.code, EXIT_USAGE);
    assert.match(r.stderr, /Not logged in/);
  });
});

describe('requests', () => {
  it('sends the key as a Bearer token and maps flags to query params', async () => {
    const fetch = fakeFetch(
      jsonResponse({ brand: { name: 'Acme' }, totals: {}, topCompetitors: [] }),
    );
    const r = await cli(
      [
        'visibility',
        '--brand',
        BRAND,
        '--from',
        '2026-12-01',
        '--to',
        '2026-12-07',
        '--region',
        'US',
      ],
      { env: { ...withKey, ANSVISOR_BASE_URL: 'http://localhost:3000/' }, fetch },
    );
    assert.equal(r.code, EXIT_OK);
    const { url, headers } = fetch.calls[0];
    assert.equal(url.origin + url.pathname, 'http://localhost:3000/api/v1/visibility-summary');
    assert.equal(url.searchParams.get('brand_id'), BRAND);
    assert.equal(url.searchParams.get('date_from'), '2026-12-01');
    assert.equal(url.searchParams.get('date_to'), '2026-12-07');
    assert.equal(url.searchParams.get('region'), 'US');
    assert.equal(url.searchParams.has('model'), false);
    assert.equal(headers.Authorization, `Bearer ${KEY}`);
  });

  it('uses the matching API path for each command', async () => {
    const paths = {
      brands: ['/api/v1/brands', { brands: [] }],
      whoami: ['/api/v1/whoami', { email: 'a@b.c' }],
      competitors: ['/api/v1/competitor-comparison', { brand: {}, competitors: [] }],
      citations: ['/api/v1/citations', { totals: {}, top_domains: [] }],
      answers: ['/api/v1/answers', { answers: [], next_cursor: null }],
    };
    for (const [name, [path, body]] of Object.entries(paths)) {
      const fetch = fakeFetch(jsonResponse(body));
      const r = await cli(
        [name, '--brand', BRAND].slice(0, name === 'brands' || name === 'whoami' ? 1 : 3),
        {
          env: withKey,
          fetch,
        },
      );
      assert.equal(r.code, EXIT_OK, name);
      assert.equal(fetch.calls[0].url.pathname, path);
    }
  });

  it('maps citations and competitors flags to the API names', async () => {
    const topic = '99999999-2222-4333-8444-555555555555';
    let fetch = fakeFetch(jsonResponse({ totals: {}, top_domains: [] }));
    await cli(
      ['citations', '--brand', BRAND, '--source', 'owned', '--limit', '20', '--topic', topic],
      {
        env: withKey,
        fetch,
      },
    );
    let q = fetch.calls[0].url.searchParams;
    assert.equal(q.get('source_filter'), 'owned');
    assert.equal(q.get('limit'), '20');
    assert.equal(q.get('topic_id'), topic);

    fetch = fakeFetch(jsonResponse({ brand: {}, competitors: [] }));
    await cli(['competitors', '--brand', BRAND, '--type', 'direct'], { env: withKey, fetch });
    q = fetch.calls[0].url.searchParams;
    assert.equal(q.get('type'), 'direct');
  });

  it('takes the brand from ANSVISOR_BRAND_ID', async () => {
    const fetch = fakeFetch(jsonResponse({ totals: {}, top_domains: [] }));
    const r = await cli(['citations'], { env: { ...withKey, ANSVISOR_BRAND_ID: BRAND }, fetch });
    assert.equal(r.code, EXIT_OK);
    assert.equal(fetch.calls[0].url.searchParams.get('brand_id'), BRAND);
  });

  it('waits and retries after a 429', async () => {
    const fetch = fakeFetch(
      jsonResponse({ error: 'Rate limit exceeded' }, 429, { 'retry-after': '2' }),
      jsonResponse({ brands: [] }),
    );
    const r = await cli(['brands'], { env: withKey, fetch });
    assert.equal(r.code, EXIT_OK);
    assert.equal(fetch.calls.length, 2);
  });
});

describe('error exit codes', () => {
  it('exits 1 with the API message on 404', async () => {
    const fetch = fakeFetch(jsonResponse({ error: 'Brand not found' }, 404));
    const r = await cli(['visibility', '--brand', BRAND], { env: withKey, fetch });
    assert.equal(r.code, EXIT_API_ERROR);
    assert.equal(r.stdout, '');
    assert.match(r.stderr, /Brand not found \(HTTP 404\)/);
  });

  it('exits 1 on 401 and on a plan limit message', async () => {
    let r = await cli(['brands'], {
      env: withKey,
      fetch: fakeFetch(jsonResponse({ error: 'Invalid API key' }, 401)),
    });
    assert.equal(r.code, EXIT_API_ERROR);
    assert.match(r.stderr, /Invalid API key/);

    r = await cli(['brands'], {
      env: withKey,
      fetch: fakeFetch(
        jsonResponse({ error: 'plan_limit', message: 'Upgrade to use the API' }, 403),
      ),
    });
    assert.equal(r.code, EXIT_API_ERROR);
    assert.match(r.stderr, /Upgrade to use the API/);
  });

  it('exits 1 when the server cannot be reached', async () => {
    const r = await cli(['brands'], {
      env: withKey,
      fetch: fakeFetch(new TypeError('fetch failed')),
    });
    assert.equal(r.code, EXIT_API_ERROR);
    assert.match(r.stderr, /Could not reach https:\/\/app\.ansvisor\.com/);
  });

  it('exits 1 when the answer is not JSON', async () => {
    const r = await cli(['brands'], {
      env: withKey,
      fetch: fakeFetch(new Response('<html>', { status: 200 })),
    });
    assert.equal(r.code, EXIT_API_ERROR);
    assert.match(r.stderr, /did not answer with JSON/);
  });

  it('exits 1 after too many 429s', async () => {
    const limited = () =>
      jsonResponse({ error: 'Rate limit exceeded' }, 429, { 'retry-after': '1' });
    const r = await cli(['brands'], {
      env: withKey,
      fetch: fakeFetch(limited, limited, limited, limited),
    });
    assert.equal(r.code, EXIT_API_ERROR);
    assert.match(r.stderr, /HTTP 429/);
  });
});

describe('answers', () => {
  const answer = (id) => ({
    id,
    platform: 'chatgpt',
    prompt: { text: 'best crm' },
    brand: {},
    citations: [],
  });

  it('streams every page as JSON lines', async () => {
    const fetch = fakeFetch(
      jsonResponse({
        answers: [answer('a'), answer('b')],
        next_cursor: 'c1',
        sentiment_note: 'off',
      }),
      jsonResponse({ answers: [answer('c')], next_cursor: null }),
    );
    const r = await cli(
      ['answers', '--brand', BRAND, '--format', 'jsonl', '--from', '2026-12-01T06:00:00Z'],
      {
        env: withKey,
        fetch,
      },
    );
    assert.equal(r.code, EXIT_OK);
    const lines = r.stdout
      .trim()
      .split('\n')
      .map((l) => JSON.parse(l));
    assert.deepEqual(
      lines.map((l) => l.id),
      ['a', 'b', 'c'],
    );
    assert.equal(fetch.calls[1].url.searchParams.get('cursor'), 'c1');
    assert.equal(fetch.calls[0].url.searchParams.get('date_from'), '2026-12-01T06:00:00Z');
    assert.match(r.stderr, /Note: off/);
  });

  it('stops after --pages and says how to continue', async () => {
    const fetch = fakeFetch(jsonResponse({ answers: [answer('a')], next_cursor: 'c1' }));
    const r = await cli(['answers', '--brand', BRAND, '--format', 'jsonl', '--pages', '1'], {
      env: withKey,
      fetch,
    });
    assert.equal(r.code, EXIT_OK);
    assert.equal(fetch.calls.length, 1);
    assert.match(r.stderr, /--cursor c1/);
  });

  it('exits 1 when a later page fails', async () => {
    const fetch = fakeFetch(
      jsonResponse({ answers: [answer('a')], next_cursor: 'c1' }),
      jsonResponse({ error: 'Failed' }, 500),
    );
    const r = await cli(['answers', '--brand', BRAND, '--format', 'jsonl'], {
      env: withKey,
      fetch,
    });
    assert.equal(r.code, EXIT_API_ERROR);
  });
});

describe('output formatting', () => {
  it('prints brands as a table', async () => {
    const fetch = fakeFetch(
      jsonResponse({
        brands: [
          { id: BRAND, name: 'Acme', region: 'US', industry: null },
          { id: 'b2', name: 'Globex Corporation', region: 'GB', industry: 'Retail' },
        ],
      }),
    );
    const r = await cli(['brands'], { env: withKey, fetch });
    const lines = r.stdout.trimEnd().split('\n');
    assert.match(lines[0], /^ID\s+NAME\s+REGION\s+INDUSTRY$/);
    assert.match(lines[1], /^-+ {2}-+ {2}-+ {2}-+$/);
    assert.match(lines[2], new RegExp(`^${BRAND}  Acme\\s+US\\s+-$`));
    assert.equal(lines[2].indexOf('US'), lines[3].indexOf('GB'));
  });

  it('prints the raw JSON with --json', async () => {
    const body = { brands: [{ id: BRAND, name: 'Acme' }] };
    const r = await cli(['brands', '--json'], {
      env: withKey,
      fetch: fakeFetch(jsonResponse(body)),
    });
    assert.deepEqual(JSON.parse(r.stdout), body);
  });

  it('prints the visibility summary', async () => {
    const body = {
      brand: { id: BRAND, name: 'Acme' },
      totals: { aiVisibilityScore: 42.345, resultCount: 10, visiblePrompts: 3, promptCount: 5 },
      topCompetitors: [{ name: 'Globex', mentions: 7, score: 51.25 }],
    };
    const r = await cli(['visibility', '--brand', BRAND], {
      env: withKey,
      fetch: fakeFetch(jsonResponse(body)),
    });
    assert.match(r.stdout, /AI Visibility Score\s+42\.3/);
    assert.match(r.stdout, /Visible prompts\s+3 of 5/);
    assert.match(r.stdout, /Globex\s+7\s+51\.3/);
  });

  it('prints competitors with the brand first and share of voice', async () => {
    const body = {
      brand: {
        name: 'Acme',
        ai_visibility_score: 30,
        total_mentions: 4,
        visible_prompts: 2,
        prompt_count: 5,
      },
      competitors: [
        { name: 'Globex', type: 'direct', ai_visibility_score: null, total_mentions: 9 },
      ],
      share_of_voice: { overall_sov_pct: 30.77 },
    };
    const r = await cli(['competitors', '--brand', BRAND], {
      env: withKey,
      fetch: fakeFetch(jsonResponse(body)),
    });
    const lines = r.stdout.split('\n');
    assert.match(lines[2], /^Acme \(you\)/);
    assert.match(lines[3], /^Globex\s+direct\s+-\s+9/);
    assert.match(r.stdout, /Share of voice: 30\.8%/);
  });

  it('shortens long cells in the answers table and points to the next page', async () => {
    const body = {
      answers: [
        {
          created_at: '2026-12-20T08:15:00.000Z',
          platform: 'chatgpt',
          prompt: { text: 'x'.repeat(100) },
          brand: { mention_count: 2, position: 1 },
          citations: [{}, {}],
          sentiment: 'positive',
        },
      ],
      next_cursor: 'abc',
    };
    const r = await cli(['answers', '--brand', BRAND], {
      env: withKey,
      fetch: fakeFetch(jsonResponse(body)),
    });
    assert.match(r.stdout, /2026-12-20 08:15\s+chatgpt\s+x{59}…\s+2\s+1\s+2\s+positive/);
    assert.match(r.stderr, /--cursor abc/);
  });
});

describe('login and logout', () => {
  const whoami = () => jsonResponse({ email: 'dev@example.com', organizationName: 'Acme' });

  it('saves the key with 0600 permissions and never prints it', async () => {
    const fetch = fakeFetch(whoami);
    const r = await cli(['login', '--base-url', 'http://localhost:3000'], {
      fetch,
      stdin: Readable.from([`${KEY}\n`]),
    });
    assert.equal(r.code, EXIT_OK);
    assert.match(r.stdout, /Logged in to http:\/\/localhost:3000 as dev@example\.com \(Acme\)/);
    assert.equal(fetch.calls[0].url.pathname, '/api/v1/whoami');
    assert.ok(!r.stdout.includes(KEY) && !r.stderr.includes(KEY));

    const file = configPath({ ANSVISOR_CONFIG_DIR: join(dir, 'ansvisor') });
    if (!isWindows) {
      assert.equal((await stat(file)).mode & 0o777, 0o600);
      assert.equal((await stat(join(dir, 'ansvisor'))).mode & 0o777, 0o700);
    }

    // The saved key and base URL are used by later commands.
    const next = fakeFetch(jsonResponse({ brands: [] }));
    const b = await cli(['brands'], { fetch: next });
    assert.equal(b.code, EXIT_OK);
    assert.equal(next.calls[0].url.origin, 'http://localhost:3000');
    assert.equal(next.calls[0].headers.Authorization, `Bearer ${KEY}`);
  });

  it(
    'narrows the permissions of a config file that already existed',
    { skip: isWindows },
    async () => {
      const configDir = join(dir, 'ansvisor');
      await mkdir(configDir, { recursive: true });
      await writeFile(join(configDir, 'config.json'), '{}', { mode: 0o644 });
      await chmod(join(configDir, 'config.json'), 0o644);
      const r = await cli(['login', '--skip-verify'], { stdin: Readable.from([KEY]) });
      assert.equal(r.code, EXIT_OK);
      assert.equal((await stat(join(configDir, 'config.json'))).mode & 0o777, 0o600);
    },
  );

  it('refuses something that is not an API key, without saving', async () => {
    for (const key of ['', 'sk-123', 'ans_oat_abc']) {
      const r = await cli(['login'], { stdin: Readable.from([key]) });
      assert.equal(r.code, EXIT_USAGE, key);
      assert.ok(!key || !r.stderr.includes(key), 'key echoed');
      await assert.rejects(stat(join(dir, 'ansvisor', 'config.json')));
    }
  });

  it('does not save a key the API refuses', async () => {
    const r = await cli(['login'], {
      fetch: fakeFetch(jsonResponse({ error: 'Invalid API key' }, 401)),
      stdin: Readable.from([KEY]),
    });
    assert.equal(r.code, EXIT_API_ERROR);
    await assert.rejects(stat(join(dir, 'ansvisor', 'config.json')));
  });

  it('warns when the key would travel over plain http', async () => {
    const r = await cli(['login', '--skip-verify', '--base-url', 'http://metrics.example.com'], {
      stdin: Readable.from([KEY]),
    });
    assert.equal(r.code, EXIT_OK);
    assert.match(r.stderr, /not HTTPS/);
  });

  it('logout deletes the saved key', async () => {
    await cli(['login', '--skip-verify'], { stdin: Readable.from([KEY]) });
    const r = await cli(['logout']);
    assert.equal(r.code, EXIT_OK);
    assert.match(r.stdout, /Logged out/);
    await assert.rejects(stat(join(dir, 'ansvisor', 'config.json')));
    assert.equal((await cli(['brands'])).code, EXIT_USAGE);
    assert.match((await cli(['logout'])).stdout, /Not logged in/);
  });
});

describe('redact', () => {
  it('removes the key from any text', () => {
    assert.equal(redact(`bad ${KEY} here ${KEY}`, KEY), 'bad [redacted] here [redacted]');
    assert.equal(redact('nothing', undefined), 'nothing');
  });
});
