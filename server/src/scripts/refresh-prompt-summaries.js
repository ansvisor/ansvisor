/**
 * Store Tracked Prompts' 30 days (00630) for every brand now, instead of
 * waiting for each brand's next settled run or the nightly sweep. Optional:
 * those fill every brand within a day of the deploy. A brand with fewer than
 * 1,000 prompts is left out by the database (its page reads the answers);
 * demo brands are skipped.
 *
 * Run (from server/):
 *   node src/scripts/refresh-prompt-summaries.js [--brand ID] [--pause-ms N] [--dry-run]
 *
 * One brand per call to refresh_prompt_summaries_30d, which reads the brand's
 * last 60 days of answers (a few seconds for 10,000 prompts), then a pause
 * (default 500 ms) as this shares the instance with live dashboards. Safe to
 * stop and run again: each call rewrites that brand's rows whole.
 */

import 'dotenv/config';
import { parseArgs } from 'node:util';
import { refreshEveryPromptSummary } from '../lib/prompt-summaries.js';

async function main() {
  const { values } = parseArgs({
    options: {
      brand: { type: 'string' },
      'pause-ms': { type: 'string' },
      'dry-run': { type: 'boolean' },
    },
  });
  const pauseMs = values['pause-ms'] === undefined ? 500 : Number(values['pause-ms']);
  if (!Number.isInteger(pauseMs) || pauseMs < 0) throw new Error('--pause-ms must be >= 0');
  const done = await refreshEveryPromptSummary({
    brand: values.brand ?? null,
    pauseMs,
    dryRun: values['dry-run'] ?? false,
  });
  console.log(`Done: ${done.stored} stored, ${done.skipped} left out of ${done.brands}.`);
}

main().catch((err) => {
  console.error(err.message);
  process.exit(1);
});
