#!/usr/bin/env node
import { readFile } from 'node:fs/promises';
import { parseArgs } from 'node:util';
import { auditHtml } from './index.js';

const usage = 'Usage: ansvisor-audit <url | file.html> [--json] [--min-score 70]';
async function readSiteFile(origin, path) {
  try {
    const response = await fetch(new URL(path, origin), { signal: AbortSignal.timeout(10000) });
    return response.ok ? await response.text() : null;
  } catch {
    return null;
  }
}
async function input(target) {
  if (!/^https?:\/\//i.test(target)) {
    return { url: 'https://example.invalid/', html: await readFile(target, 'utf8') };
  }
  const response = await fetch(target, { signal: AbortSignal.timeout(20000) });
  if (!response.ok) throw new Error('Page returned HTTP ' + response.status);
  const url = response.url;
  const [html, robotsTxt, llmsTxt] = await Promise.all([
    response.text(),
    readSiteFile(url, '/robots.txt'),
    readSiteFile(url, '/llms.txt'),
  ]);
  return { url, html, robotsTxt, llmsTxt };
}
async function main() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      json: { type: 'boolean' },
      'min-score': { type: 'string' },
      help: { type: 'boolean', short: 'h' },
    },
  });
  if (values.help) {
    console.log(usage);
    return;
  }
  if (positionals.length !== 1) throw new Error(usage);
  const raw = values['min-score'];
  const minimum = Number(raw);
  if (
    raw !== undefined &&
    (!raw.trim() || !Number.isFinite(minimum) || minimum < 0 || minimum > 100)
  )
    throw new Error('--min-score must be between 0 and 100');
  const result = await auditHtml(await input(positionals[0]));
  const points = result.totalScore === null ? null : result.totalScore * 100;
  if (values.json) console.log(JSON.stringify(result));
  else {
    console.table(result.signals.map(({ key, status, score }) => ({ key, status, score })));
    console.log('Total:', points === null ? 'n/a' : points.toFixed(2) + '/100');
  }
  if (raw !== undefined && (points === null || points < minimum)) process.exitCode = 1;
}
main().catch((error) => {
  console.error(error.message);
  process.exitCode = 2;
});
