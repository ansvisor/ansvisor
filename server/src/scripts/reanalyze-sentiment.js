/**
 * Analyse again the answers saved as neutral because their sentiment
 * analysis failed. From 12 Dec 2026 the sentiment models failed on every
 * answer, and tracking (analyzeSentimentAI, sentiment.js) saved each answer
 * naming a brand as neutral: Net sentiment read 0, and those answers'
 * visibility scores lost the positive bonus. Run by hand on the API server,
 * which has the Supabase service key and the sentiment models' keys, once
 * the models answer again:
 *
 *   node src/scripts/reanalyze-sentiment.js --from 2026-12-12 --dry-run
 *   node src/scripts/reanalyze-sentiment.js --from 2026-12-12 --max-calls 20
 *   node src/scripts/reanalyze-sentiment.js --from 2026-12-12
 *
 * Options:
 *   --from <YYYY-MM-DD>       first UTC day of the answers (required)
 *   --to <YYYY-MM-DD>         last UTC day, included (default: today, UTC)
 *   --brand <id>              one brand only
 *   --dry-run                 count the answers per brand and day: no model
 *                             call, no write, no progress kept
 *   --max-calls <n>           answers sent for analysis in this run (default
 *                             2000); run the same command again to go on
 *   --progress-file <path>    where the progress is kept (default
 *                             reanalyze-sentiment-progress.json in the
 *                             current folder)
 *
 * Which answers: answers naming the brand (mention_count > 0) still saved as
 * neutral, created in the range, of every brand but the demo ones. Real
 * neutrals are among them: they come back neutral and stay as they are. An
 * answer a person corrected (sentiment_overrides, 00160) keeps that verdict
 * and is skipped.
 *
 * Each answer is analysed as tracking analyses it (analyzeSentimentStrict:
 * the brand's name, domains and other names), except that a failure is
 * reported rather than read as neutral: the answer is left untouched and
 * counted. The run stops when its first answers all fail (the models still
 * fail) or FAILS_IN_A_ROW fail in a row. A new verdict writes the answer's
 * sentiment, and its visibility score with the sentiment bonus swapped
 * (rescoreForSentiment, response-parser.js), only while it is still neutral.
 *
 * In chunks: a brand at a time, a UTC day at a time. Once a brand's days are
 * done, or the run stops in them, its rollups for the days it wrote are
 * refreshed as for answers outside a run (refreshBrandDays): Visibility,
 * Mentions, Perception and Lost this week show the repaired answers. Lost's
 * 30 days follow at the nightly sweep.
 *
 * Resumable and idempotent: a changed answer leaves the filter, and the
 * progress file keeps, per brand, the days finished (every answer analysed,
 * the rollups refreshed), which a run again skips; the answers that came back
 * neutral on a day not finished yet, which are not sent again; and the days
 * written whose rollups are still to refresh. Today is never finished, as its
 * answers are still arriving. Delete the file to start over.
 *
 * It prints counts, brand ids and names, never an answer's text.
 */

import { pathToFileURL } from 'node:url';
import { readFile, rename, writeFile } from 'node:fs/promises';
import { DEFAULT_MAX_CALLS, isUtcDay, run, supabaseStore } from '../lib/sentiment-repair.js';

export const USAGE =
  'Usage: node src/scripts/reanalyze-sentiment.js --from <YYYY-MM-DD> [--to <YYYY-MM-DD>] ' +
  '[--brand <id>] [--dry-run] [--max-calls <n>] [--progress-file <path>]';

export const DEFAULT_PROGRESS_FILE = 'reanalyze-sentiment-progress.json';

function parseDay(flag, text) {
  if (!isUtcDay(text)) {
    throw new Error(`${flag} isn't a day (YYYY-MM-DD): ${text ?? ''}`);
  }
  return text;
}

/** The command line's options. Throws on an unknown or bad one. */
export function parseArgs(argv, today = new Date().toISOString().slice(0, 10)) {
  const opts = {
    from: null,
    to: today,
    brandId: null,
    dryRun: false,
    maxCalls: DEFAULT_MAX_CALLS,
    progressFile: DEFAULT_PROGRESS_FILE,
    help: false,
  };
  const args = [...argv];
  while (args.length) {
    const arg = args.shift();
    const eq = arg.indexOf('=');
    const flag = eq === -1 ? arg : arg.slice(0, eq);
    const value = () => (eq === -1 ? args.shift() : arg.slice(eq + 1));
    if (flag === '--dry-run') opts.dryRun = true;
    else if (flag === '--help' || flag === '-h') opts.help = true;
    else if (flag === '--from') opts.from = parseDay('--from', value());
    else if (flag === '--to') opts.to = parseDay('--to', value());
    else if (flag === '--brand') {
      opts.brandId = value() ?? '';
      if (!opts.brandId) throw new Error('--brand needs a brand id');
    } else if (flag === '--max-calls') {
      const text = value() ?? '';
      opts.maxCalls = Number(text);
      if (!Number.isInteger(opts.maxCalls) || opts.maxCalls < 1) {
        throw new Error(`--max-calls isn't a whole number above 0: ${text}`);
      }
    } else if (flag === '--progress-file') {
      opts.progressFile = value() ?? '';
      if (!opts.progressFile) throw new Error('--progress-file needs a path');
    } else throw new Error(`Unknown option: ${arg}`);
  }
  if (opts.help) return opts;
  if (!opts.from) throw new Error('--from is required, e.g. --from 2026-12-12');
  if (opts.from > opts.to) throw new Error(`--from ${opts.from} is after --to ${opts.to}`);
  return opts;
}

/** The first line of an error, for the summary. */
const errorLine = (err) => String(err?.message ?? err).split('\n')[0];

/** The exit code: 1 when the run stopped because the models fail. */
export function exitCodeOf(result) {
  return result.stopped === 'failing' ? 1 : 0;
}

/** The progress kept in a JSON file, written whole each time (a temp file, then renamed). */
export function fileProgress(path) {
  return {
    async load() {
      try {
        return JSON.parse(await readFile(path, 'utf8'));
      } catch (err) {
        if (err.code === 'ENOENT') return { brands: {} };
        throw new Error(`The progress file ${path} could not be read: ${errorLine(err)}`);
      }
    },
    async save(state) {
      await writeFile(`${path}.tmp`, JSON.stringify(state));
      await rename(`${path}.tmp`, path);
    },
  };
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isMain) {
  let opts;
  try {
    opts = parseArgs(process.argv.slice(2));
  } catch (err) {
    console.error(`${err.message}\n${USAGE}`);
    process.exit(2);
  }
  if (opts.help) {
    console.log(USAGE);
    process.exit(0);
  }
  await import('dotenv/config');
  const { default: supabaseAdmin } = await import('../config/supabase.js');
  const { analyzeSentimentStrict } = await import('../lib/sentiment.js');
  const { readBrandAliases } = await import('../lib/brand-aliases-read.js');
  const { refreshBrandDays } = await import('../lib/insights-rollups.js');
  try {
    const result = await run(opts, {
      store: supabaseStore(supabaseAdmin, { readBrandAliases, refreshBrandDays }),
      analyze: (text, brand) =>
        analyzeSentimentStrict(text, brand.brandName, brand.domains, brand.aliases),
      progress: fileProgress(opts.progressFile),
      log: (line) => console.log(line),
    });
    process.exit(exitCodeOf(result));
  } catch (err) {
    console.error(`reanalyze-sentiment: ${err instanceof Error ? err.message : 'failed'}`);
    process.exit(1);
  }
}
