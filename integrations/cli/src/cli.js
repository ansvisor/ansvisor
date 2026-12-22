import { readFile } from 'node:fs/promises';
import { parseArgs } from 'node:util';
import { ApiError, apiGet } from './api.js';
import {
  DEFAULT_BASE_URL,
  configPath,
  deleteConfig,
  isInsecureRemote,
  normalizeBaseUrl,
  readConfig,
  writeConfig,
} from './config.js';
import {
  formatAnswers,
  formatBrands,
  formatCitations,
  formatCompetitors,
  formatVisibility,
  formatWhoami,
} from './format.js';

/** Exit codes: 0 success, 1 the API or network failed, 2 the command line was wrong. */
export const EXIT_OK = 0;
export const EXIT_API_ERROR = 1;
export const EXIT_USAGE = 2;

export class UsageError extends Error {
  constructor(message) {
    super(message);
    this.name = 'UsageError';
  }
}

const SOURCE_FILTERS = ['all', 'owned', 'competitor', 'external'];
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const COMMON_OPTIONS = {
  help: { type: 'boolean', short: 'h' },
  json: { type: 'boolean' },
  format: { type: 'string' },
  'base-url': { type: 'string' },
};

const WINDOW_OPTIONS = {
  brand: { type: 'string', short: 'b' },
  from: { type: 'string' },
  to: { type: 'string' },
};

const COMMANDS = {
  login: {
    summary: 'Save an API key (read from a hidden prompt or stdin)',
    usage: 'ansvisor login [--base-url <url>] [--skip-verify]',
    options: { 'skip-verify': { type: 'boolean' } },
    run: login,
  },
  logout: {
    summary: 'Delete the saved API key',
    usage: 'ansvisor logout',
    options: {},
    run: logout,
  },
  whoami: {
    summary: 'Show who the API key acts as',
    usage: 'ansvisor whoami [--json]',
    options: {},
    path: '/api/v1/whoami',
    params: () => ({}),
    format: formatWhoami,
  },
  brands: {
    summary: 'List the brands the key may read',
    usage: 'ansvisor brands [--json]',
    options: {},
    path: '/api/v1/brands',
    params: () => ({}),
    format: formatBrands,
  },
  visibility: {
    summary: "A brand's AI Visibility Score and top competitors",
    usage:
      'ansvisor visibility --brand <id> [--from YYYY-MM-DD] [--to YYYY-MM-DD] [--model <slugs>] [--region <code>] [--json]',
    options: {
      ...WINDOW_OPTIONS,
      model: { type: 'string' },
      region: { type: 'string' },
    },
    path: '/api/v1/visibility-summary',
    params: (v) => ({ ...windowParams(v), model: v.model, region: v.region }),
    format: formatVisibility,
  },
  competitors: {
    summary: 'The brand against its competitors, with share of voice',
    usage:
      'ansvisor competitors --brand <id> [--from] [--to] [--model] [--region] [--topic <id>] [--type <type>] [--json]',
    options: {
      ...WINDOW_OPTIONS,
      model: { type: 'string' },
      region: { type: 'string' },
      topic: { type: 'string' },
      type: { type: 'string' },
    },
    path: '/api/v1/competitor-comparison',
    params: (v) => ({
      ...windowParams(v),
      model: v.model,
      region: v.region,
      topic_id: uuidOption(v.topic, '--topic'),
      type: v.type,
    }),
    format: formatCompetitors,
  },
  citations: {
    summary: 'The domains and pages AI answers cite',
    usage:
      'ansvisor citations --brand <id> [--from] [--to] [--model] [--region] [--topic <id>] [--source all|owned|competitor|external] [--limit 1-200] [--json]',
    options: {
      ...WINDOW_OPTIONS,
      model: { type: 'string' },
      region: { type: 'string' },
      topic: { type: 'string' },
      source: { type: 'string' },
      limit: { type: 'string' },
    },
    path: '/api/v1/citations',
    params: (v) => {
      if (v.source !== undefined && !SOURCE_FILTERS.includes(v.source)) {
        throw new UsageError(`--source must be one of: ${SOURCE_FILTERS.join(', ')}`);
      }
      return {
        ...windowParams(v),
        model: v.model,
        region: v.region,
        topic_id: uuidOption(v.topic, '--topic'),
        source_filter: v.source,
        limit: intOption(v.limit, '--limit', 1, 200),
      };
    },
    format: formatCitations,
  },
  answers: {
    summary: 'Every stored AI answer, in full (--format jsonl follows every page)',
    usage:
      'ansvisor answers --brand <id> [--from] [--to] [--platform <slug>] [--prompt <id>] [--limit 1-500] [--cursor <c>] [--pages <n>] [--format table|json|jsonl]',
    options: {
      ...WINDOW_OPTIONS,
      platform: { type: 'string' },
      prompt: { type: 'string' },
      limit: { type: 'string' },
      cursor: { type: 'string' },
      pages: { type: 'string' },
    },
    formats: ['table', 'json', 'jsonl'],
    run: answers,
  },
};

/**
 * Runs the CLI and resolves to its exit code. Everything it touches comes in
 * through `io`, so tests can pass a fake `fetch`, environment and streams.
 */
export async function run(argv, io = {}) {
  const ctx = {
    env: io.env ?? process.env,
    stdout: io.stdout ?? process.stdout,
    stderr: io.stderr ?? process.stderr,
    stdin: io.stdin ?? process.stdin,
    fetch: io.fetch ?? globalThis.fetch,
    sleep: io.sleep,
    apiKey: undefined,
  };

  try {
    const [name, ...rest] = argv;
    if (name === undefined) {
      ctx.stderr.write(mainHelp());
      return EXIT_USAGE;
    }
    if (name === '-h' || name === '--help' || name === 'help') {
      ctx.stdout.write(mainHelp());
      return EXIT_OK;
    }
    if (name === '-v' || name === '--version') {
      ctx.stdout.write(`${await version()}\n`);
      return EXIT_OK;
    }

    const command = Object.hasOwn(COMMANDS, name) ? COMMANDS[name] : undefined;
    if (!command) throw new UsageError(`Unknown command "${name}". Run "ansvisor --help".`);

    const values = parseCommandArgs(command, rest);
    if (values.help) {
      ctx.stdout.write(commandHelp(name, command));
      return EXIT_OK;
    }
    return await (command.run ?? fetchAndPrint)(ctx, values, command);
  } catch (err) {
    return report(ctx, err);
  }
}

/** Parses one command's options; anything it does not know is a usage error. */
export function parseCommandArgs(command, args) {
  let parsed;
  try {
    parsed = parseArgs({
      args,
      options: { ...COMMON_OPTIONS, ...command.options },
      allowPositionals: false,
      strict: true,
    });
  } catch (err) {
    throw new UsageError(err.message);
  }
  const values = { ...parsed.values };
  const formats = command.formats ?? ['table', 'json'];
  if (values.json && values.format && values.format !== 'json') {
    throw new UsageError('Use either --json or --format, not both');
  }
  values.format = values.json ? 'json' : (values.format ?? 'table');
  if (!formats.includes(values.format)) {
    throw new UsageError(`--format must be one of: ${formats.join(', ')}`);
  }
  return values;
}

function windowParams(v) {
  return {
    brand_id: brandOption(v),
    date_from: dateOption(v.from, '--from'),
    date_to: dateOption(v.to, '--to'),
  };
}

function brandOption(v) {
  const brand = v.brand ?? v.envBrand;
  if (!brand) throw new UsageError('--brand <id> is required (list ids with "ansvisor brands")');
  return uuidOption(brand, '--brand');
}

function uuidOption(value, flag) {
  if (value === undefined) return undefined;
  if (!UUID_RE.test(value)) throw new UsageError(`${flag} must be an id (a UUID)`);
  return value;
}

function dateOption(value, flag, { allowTimestamp = false } = {}) {
  if (value === undefined) return undefined;
  if (DATE_RE.test(value)) return value;
  if (allowTimestamp && DATE_RE.test(value.slice(0, 10)) && !Number.isNaN(Date.parse(value))) {
    return value;
  }
  throw new UsageError(
    `${flag} must be a date (YYYY-MM-DD)${allowTimestamp ? ' or an ISO timestamp' : ''}`,
  );
}

function intOption(value, flag, min, max) {
  if (value === undefined) return undefined;
  const n = Number(value);
  if (!/^\d+$/.test(value) || n < min || n > max) {
    throw new UsageError(`${flag} must be a whole number from ${min} to ${max}`);
  }
  return n;
}

async function connection(ctx, values) {
  const config = await readConfig(ctx.env);
  const rawBase =
    values['base-url'] ?? ctx.env.ANSVISOR_BASE_URL ?? config.base_url ?? DEFAULT_BASE_URL;
  const baseUrl = normalizeBaseUrl(rawBase);
  if (!baseUrl)
    throw new UsageError('--base-url must be an http(s) URL, for example https://app.ansvisor.com');
  const apiKey = ctx.env.ANSVISOR_API_KEY || config.api_key;
  if (!apiKey) {
    throw new UsageError('Not logged in. Run "ansvisor login" or set ANSVISOR_API_KEY.');
  }
  ctx.apiKey = apiKey;
  warnIfInsecure(ctx, baseUrl);
  return { baseUrl, apiKey, fetch: ctx.fetch, sleep: ctx.sleep };
}

function warnIfInsecure(ctx, baseUrl) {
  if (isInsecureRemote(baseUrl)) {
    ctx.stderr.write(
      `Warning: ${baseUrl} is not HTTPS, so the API key travels unencrypted. Use https:// outside your own machine.\n`,
    );
  }
}

async function fetchAndPrint(ctx, values, command) {
  values.envBrand = ctx.env.ANSVISOR_BRAND_ID;
  const params = command.params(values);
  const conn = await connection(ctx, values);
  const body = await apiGet(command.path, params, conn);
  print(ctx, values, body, command.format);
  return EXIT_OK;
}

function print(ctx, values, body, formatter) {
  if (values.format === 'json') {
    ctx.stdout.write(`${JSON.stringify(body, null, 2)}\n`);
  } else {
    ctx.stdout.write(formatter(body));
  }
}

async function answers(ctx, values) {
  values.envBrand = ctx.env.ANSVISOR_BRAND_ID;
  const params = {
    brand_id: brandOption(values),
    date_from: dateOption(values.from, '--from', { allowTimestamp: true }),
    date_to: dateOption(values.to, '--to', { allowTimestamp: true }),
    platform: values.platform,
    prompt_id: uuidOption(values.prompt, '--prompt'),
    limit: intOption(values.limit, '--limit', 1, 500),
    cursor: values.cursor,
  };
  const maxPages = intOption(values.pages, '--pages', 1, 1_000_000);
  const conn = await connection(ctx, values);

  if (values.format !== 'jsonl') {
    const body = await apiGet('/api/v1/answers', params, conn);
    print(ctx, values, body, formatAnswers);
    if (values.format === 'table' && body.next_cursor) {
      ctx.stderr.write(`More answers: add --cursor ${body.next_cursor}\n`);
    }
    return EXIT_OK;
  }

  let cursor = params.cursor;
  let noted = false;
  for (let page = 1; ; page += 1) {
    const body = await apiGet('/api/v1/answers', { ...params, cursor }, conn);
    if (body.sentiment_note && !noted) {
      ctx.stderr.write(`Note: ${body.sentiment_note}\n`);
      noted = true;
    }
    for (const answer of body.answers ?? []) {
      ctx.stdout.write(`${JSON.stringify(answer)}\n`);
    }
    cursor = body.next_cursor;
    if (!cursor) return EXIT_OK;
    if (maxPages !== undefined && page >= maxPages) {
      ctx.stderr.write(`Stopped after ${page} page(s). Continue with --cursor ${cursor}\n`);
      return EXIT_OK;
    }
  }
}

async function login(ctx, values) {
  const config = await readConfig(ctx.env);
  const rawBase =
    values['base-url'] ?? ctx.env.ANSVISOR_BASE_URL ?? config.base_url ?? DEFAULT_BASE_URL;
  const baseUrl = normalizeBaseUrl(rawBase);
  if (!baseUrl)
    throw new UsageError('--base-url must be an http(s) URL, for example https://app.ansvisor.com');

  const apiKey = ctx.stdin.isTTY
    ? await promptHidden(ctx.stdin, ctx.stderr, 'API key (input hidden): ')
    : (await readAll(ctx.stdin)).trim();
  ctx.apiKey = apiKey;
  if (!apiKey)
    throw new UsageError('No API key given. Paste it at the prompt or pipe it on stdin.');
  if (!apiKey.startsWith('ans_') || apiKey.startsWith('ans_oat_') || /\s/.test(apiKey)) {
    throw new UsageError(
      'That is not an Ansvisor API key. Create one (it starts with ans_) under Settings → MCP & API Keys.',
    );
  }
  warnIfInsecure(ctx, baseUrl);

  let who = null;
  if (!values['skip-verify']) {
    who = await apiGet(
      '/api/v1/whoami',
      {},
      { baseUrl, apiKey, fetch: ctx.fetch, sleep: ctx.sleep },
    );
  }
  const file = await writeConfig({ base_url: baseUrl, api_key: apiKey }, ctx.env);
  const as = who
    ? ` as ${who.email ?? 'unknown'}${who.organizationName ? ` (${who.organizationName})` : ''}`
    : '';
  ctx.stdout.write(`Logged in to ${baseUrl}${as}. Key saved to ${file}\n`);
  return EXIT_OK;
}

async function logout(ctx) {
  const removed = await deleteConfig(ctx.env);
  ctx.stdout.write(removed ? `Logged out. Removed ${configPath(ctx.env)}\n` : 'Not logged in.\n');
  if (ctx.env.ANSVISOR_API_KEY) {
    ctx.stderr.write('ANSVISOR_API_KEY is still set in this environment.\n');
  }
  return EXIT_OK;
}

function report(ctx, err) {
  const message = redact(err?.message ?? String(err), ctx.apiKey);
  if (err instanceof UsageError) {
    ctx.stderr.write(`Error: ${message}\n`);
    return EXIT_USAGE;
  }
  if (err instanceof ApiError) {
    ctx.stderr.write(`Error: ${message}${err.status ? ` (HTTP ${err.status})` : ''}\n`);
    return EXIT_API_ERROR;
  }
  ctx.stderr.write(`Error: ${message}\n`);
  return EXIT_API_ERROR;
}

/** Never let the key reach the terminal, even inside an error message. */
export function redact(text, apiKey) {
  if (!apiKey) return text;
  return text.split(apiKey).join('[redacted]');
}

async function readAll(stream) {
  let text = '';
  for await (const chunk of stream) text += chunk;
  return text;
}

function promptHidden(stdin, stderr, question) {
  return new Promise((resolve, reject) => {
    let value = '';
    const finish = () => {
      stdin.setRawMode(false);
      stdin.pause();
      stdin.off('data', onData);
      stderr.write('\n');
    };
    const onData = (chunk) => {
      for (const ch of String(chunk)) {
        if (ch === '\r' || ch === '\n') {
          finish();
          resolve(value.trim());
          return;
        }
        if (ch === '\u0003' || ch === '\u0004') {
          finish();
          reject(new UsageError('Cancelled'));
          return;
        }
        if (ch === '\u007f' || ch === '\b') value = value.slice(0, -1);
        else if (ch >= ' ') value += ch;
      }
    };
    stderr.write(question);
    stdin.setEncoding('utf8');
    stdin.setRawMode(true);
    stdin.on('data', onData);
    stdin.resume();
  });
}

async function version() {
  const pkg = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'));
  return pkg.version;
}

function mainHelp() {
  const width = Math.max(...Object.keys(COMMANDS).map((n) => n.length));
  const lines = Object.entries(COMMANDS).map(([n, c]) => `  ${n.padEnd(width)}  ${c.summary}`);
  return `Usage: ansvisor <command> [options]

Read AI visibility metrics from the Ansvisor Public Metrics API.

Commands:
${lines.join('\n')}

Options for every command:
  --json             Print the API's JSON instead of a table
  --base-url <url>   The Ansvisor web app (default ${DEFAULT_BASE_URL})
  -h, --help         Help for a command

Environment:
  ANSVISOR_API_KEY   Use this key instead of the saved one (for CI)
  ANSVISOR_BASE_URL  Use this base URL instead of the saved one
  ANSVISOR_BRAND_ID  The default --brand

Exit codes: 0 success, 1 API or network error, 2 wrong command line or not logged in.
`;
}

function commandHelp(name, command) {
  return `Usage: ${command.usage}\n\n${command.summary}.\nRun "ansvisor --help" for the shared options.\n`;
}
