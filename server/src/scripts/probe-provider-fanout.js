/**
 * Ask the answer provider for one answer and show where its query fan-out is, if
 * anywhere: every field that looks like a search the engine ran, and what we
 * would store. Since the provider change only ChatGPT's answers carry their
 * searches (Prompts › Query fan-outs lists Gemini, Google AI Mode, Google AI
 * Overviews and Bing AI Mode as "not shared"); the provider's docs name no fan-out
 * field, so this reads a real answer to find out.
 *
 * Run from server/, with the provider's API key in .env. Sends ONE task per
 * run, billed like a tracked answer:
 *   node src/scripts/probe-provider-fanout.js [platform] ["prompt"] [country] [param=value ...]
 *   platform defaults to gemini-web; e.g. google-aimode, google-aio, copilot-web
 *   extra params go into the action's params, e.g. force_search=true
 *   (Gemini), paa_aioverview=true (AI Overviews), include_html=true
 *
 * Prints a summary and writes the full job to a temp file. Never prints the
 * API key.
 */
import 'dotenv/config';
import { writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  ANAKIN_API as PROVIDER_API,
  ANAKIN_ENGINES as PROVIDER_ENGINES,
  answerPayload,
  buildTaskBody,
  parseScraperResponse,
} from '../lib/anakin-scraper.js';

const [
  platform = 'gemini-web',
  prompt = 'Best AI visibility tools for tracking brand mentions in AI answers',
  country = 'us',
  ...extra
] = process.argv.slice(2);

const key = process.env.ANAKIN_API_KEY;
if (!key) {
  console.error("The provider's API key is not set (server/.env).");
  process.exit(1);
}
if (!PROVIDER_ENGINES[platform]) {
  console.error(
    `Unknown platform "${platform}". One of: ${Object.keys(PROVIDER_ENGINES).join(', ')}`,
  );
  process.exit(1);
}

/** "force_search=true" → { force_search: true }; numbers and booleans parsed. */
function parseParam(arg) {
  const at = arg.indexOf('=');
  if (at < 1) return null;
  const raw = arg.slice(at + 1);
  const value =
    raw === 'true' ? true : raw === 'false' ? false : /^\d+$/.test(raw) ? Number(raw) : raw;
  return [arg.slice(0, at), value];
}

// The request production sends, plus any extra params to try.
const body = buildTaskBody(prompt, platform, country.toUpperCase());
body.params = { ...body.params, ...Object.fromEntries(extra.map(parseParam).filter(Boolean)) };

const headers = { 'X-API-Key': key, 'Content-Type': 'application/json' };
const submit = await fetch(`${PROVIDER_API}/v1/wire/task`, {
  method: 'POST',
  headers,
  body: JSON.stringify(body),
});
const submitted = await submit.json().catch(() => ({}));
if (!submit.ok || !submitted.job_id) {
  console.error(`Submit failed (${submit.status}):`, JSON.stringify(submitted).slice(0, 300));
  process.exit(1);
}
console.log(
  `Submitted ${platform} (${body.action_id}) with params ${Object.keys(body.params).join(', ')}; waiting for the answer…`,
);

let job = {};
for (let i = 0; i < 60; i++) {
  await new Promise((resolve) => setTimeout(resolve, 10_000));
  const res = await fetch(`${PROVIDER_API}/v1/wire/jobs/${encodeURIComponent(submitted.job_id)}`, {
    headers,
  });
  job = await res.json().catch(() => ({}));
  if (['completed', 'failed', 'EXECUTION_FAILED'].includes(job.status)) break;
}

const file = join(tmpdir(), `provider-fanout-${platform}-${Date.now()}.json`);
writeFileSync(file, JSON.stringify(job, null, 2));

const describe = (value) =>
  Array.isArray(value)
    ? `array(${value.length}) ${JSON.stringify(value.slice(0, 3)).slice(0, 200)}`
    : typeof value === 'string'
      ? `string ${JSON.stringify(value.slice(0, 120))}`
      : typeof value;

// Every key that looks like a search, wherever it sits.
const queryKeys = [];
const walk = (value, path) => {
  if (!value || typeof value !== 'object' || queryKeys.length >= 40) return;
  for (const [k, v] of Object.entries(value)) {
    const p = path ? `${path}.${k}` : k;
    if (/search|quer|fan.?out|related|follow|people_also|paa|grounding/i.test(k)) {
      queryKeys.push(`${p}: ${describe(v)}`.slice(0, 260));
    }
    walk(v, p);
  }
};
const payload = answerPayload(job);
walk(job, '');

let stored = [];
try {
  stored = parseScraperResponse(job, platform, { region: country.toUpperCase() }).search_queries;
} catch (err) {
  stored = `parse failed: ${err.message}`;
}

console.log(
  JSON.stringify(
    {
      platform,
      action: body.action_id,
      status: job.status,
      credits: job.credits_used,
      answerKeys: Object.keys(payload),
      queryLikeKeys: queryKeys,
      weWouldStore: Array.isArray(stored) ? `${stored.length} sub-queries` : stored,
      fullJob: file,
    },
    null,
    2,
  ),
);
process.exit(0);
