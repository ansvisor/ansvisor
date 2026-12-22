#!/usr/bin/env node

/**
 * Generates a deterministic monthly aggregate AI visibility CSV built solely
 * from the synthetic Brewline Coffee demo generators (`server/src/lib/demo/`).
 *
 * - Zero database access
 * - Zero customer data (every entity uses RFC 2606 `.example` domains)
 * - Zero network requests
 * - Zero environment variables required
 *
 * Usage:
 *   node scripts/open-dataset.mjs [--output <path>]
 */

import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  BRAND,
  BRAND_TRAITS,
  COMPETITORS,
  PLATFORMS,
  PROMPTS,
  SOURCES,
} from '../server/src/lib/demo/brewline.js';
import { seededRandom } from '../server/src/lib/demo/random.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = resolve(__dirname, '..');
export const DEFAULT_OUTPUT_PATH = resolve(
  REPO_ROOT,
  'datasets/ai-visibility-demo/ai-visibility-demo.csv',
);

const DAY_MS = 24 * 60 * 60 * 1000;
const RUNS = 10;
const RUN_EVERY_DAYS = 3;
const TRACKED_DAYS = 30;
const SPAN_DAYS = (RUNS - 1) * RUN_EVERY_DAYS;
const SEED = 'brewline';

/**
 * Fixed calendar end date so the exported 30-day window is byte-for-byte
 * identical regardless of when the script is executed.
 */
export const DEFAULT_END_DATE = '2026-10-31';

/**
 * Mirrors `LOST_SCRIPT` in `server/src/lib/demo/core.js`.
 */
const LOST_SCRIPT = [
  { prompt: 'espresso', platform: 'chatgpt-web', kind: 'gone', lead: 'northbound' },
  { prompt: 'single-origin', platform: 'google-aimode', kind: 'gone', lead: 'northbound' },
  { prompt: 'buy-online', platform: 'gemini-web', kind: 'gone', lead: 'kettle' },
  { prompt: 'decaf', platform: 'chatgpt-web', kind: 'dropped', lead: 'northbound' },
  { prompt: 'gift', platform: 'google-aio', kind: 'back' },
  { prompt: 'worth-it', platform: 'google-aimode', kind: 'back' },
];

/**
 * Mirrors `FLAT_SCRIPT` in `server/src/lib/demo/core.js`.
 */
const FLAT_SCRIPT = {
  prompts: ['best-subscriptions', 'low-acid'],
  platform: 'chatgpt-web',
  days: [
    [19, 25],
    [8, 14],
  ],
};

/**
 * Mirrors `PROMPT_BIAS` in `server/src/lib/demo/core.js`.
 */
const PROMPT_BIAS = {
  freshness: 0.12,
  'buy-online': 0.08,
  gift: -0.05,
  'fair-trade': -0.12,
  'low-acid': -0.18,
};

/**
 * Mirrors `BRAND_PAGE` in `server/src/lib/demo/core.js`.
 */
const BRAND_PAGE = {
  espresso: '/coffee/espresso-roast',
  decaf: '/coffee/decaf',
  gift: '/gifts',
  freshness: '/blog/how-fresh-should-coffee-beans-be',
  'worth-it': '/blog/how-fresh-should-coffee-beans-be',
};

/**
 * Deterministic source-class mapping for the synthetic `.example` publishers.
 * Matches the source categories used in the web app (`you`, `competitor`,
 * `editorial`, `review`, `forum`).
 */
const PUBLISHER_CLASS = {
  'beanbulletin.example': 'editorial',
  'roastnotes.example': 'editorial',
  'dailybrewnews.example': 'editorial',
  'cupcompare.example': 'review',
  'brewersforum.example': 'forum',
};

export const CSV_COLUMNS = [
  'date',
  'platform',
  'brand',
  'brand_domain',
  'prompt_count',
  'answers_count',
  'brand_mentioned_count',
  'visibility_pct',
  'brand_mentions',
  'competitor_mentions',
  'total_brand_mentions',
  'share_of_voice_pct',
  'avg_brand_position',
  'sentiment_positive',
  'sentiment_neutral',
  'sentiment_negative',
  'citations_total',
  'citations_brand',
  'citations_competitor',
  'citations_editorial',
  'citations_review',
  'citations_forum',
  'northbound_visibility_pct',
  'kettle_visibility_pct',
  'ritual_visibility_pct',
  'daybreak_visibility_pct',
];

function scriptedAnswer(promptKey, platformId, daysAgo) {
  if (
    FLAT_SCRIPT.prompts.includes(promptKey) &&
    FLAT_SCRIPT.days.some(([from, to]) => daysAgo >= from && daysAgo <= to)
  ) {
    return { brand: platformId === FLAT_SCRIPT.platform ? 'first' : 'absent' };
  }
  const line = LOST_SCRIPT.find((l) => l.prompt === promptKey && l.platform === platformId);
  const week = Math.floor(daysAgo / 7);
  if (!line || week > 2) return null;
  if (line.kind === 'back') return { brand: week === 1 ? 'absent' : 'first' };
  if (week > 0) return { brand: 'first', without: line.lead };
  return { brand: line.kind === 'gone' ? 'absent' : 'third', lead: line.lead };
}

function answerSources(prompt, platform, { brandNamed, competitorsNamed, progress }, rng) {
  const count = rng.int(platform.citations[0], platform.citations[1]);
  const picked = [];
  if (brandNamed && rng.chance(0.5 + 0.2 * progress)) {
    const path = BRAND_PAGE[prompt.key] ?? '/subscriptions';
    const page = SOURCES.brand.find((p) => p.path === path);
    picked.push({ domain: BRAND.domain, sourceClass: 'brand', path: page.path });
  }
  for (const competitor of competitorsNamed) {
    if (picked.length >= count || !rng.chance(0.35)) continue;
    const page = rng.pick(SOURCES.competitor[competitor.key]);
    picked.push({ domain: competitor.domain, sourceClass: 'competitor', path: page.path });
  }
  const publisherPages = rng.shuffle(
    SOURCES.publishers.flatMap((p) =>
      p.pages.map((page) => ({
        domain: p.domain,
        sourceClass: PUBLISHER_CLASS[p.domain] ?? 'editorial',
        path: page.path,
      })),
    ),
  );
  for (const page of publisherPages) {
    if (picked.length >= count) break;
    picked.push(page);
  }
  return picked;
}

function simulateAnswer(prompt, platform, { seed, daysAgo, progress }) {
  const rng = seededRandom(`${SEED}:${seed}:${prompt.key}:${platform.id}`);
  const script = scriptedAnswer(prompt.key, platform.id, daysAgo);

  const mentionChance =
    platform.mention[0] +
    (platform.mention[1] - platform.mention[0]) * progress +
    (PROMPT_BIAS[prompt.key] ?? 0);
  const brandNamed = script
    ? script.brand !== 'absent'
    : Boolean(prompt.namesBrand) || rng.chance(mentionChance);

  const competitorsNamed = COMPETITORS.filter(
    (c) =>
      c.key !== script?.without &&
      (c.key === script?.lead ||
        (prompt.namesBrand && c.key === 'northbound') ||
        rng.chance(c.presence)),
  );
  for (const competitor of COMPETITORS) {
    const enough =
      script?.brand === 'third'
        ? competitorsNamed.length >= 2
        : competitorsNamed.length + (brandNamed ? 1 : 0) >= 2;
    if (enough) break;
    if (competitor.key === script?.without) continue;
    if (!competitorsNamed.includes(competitor)) competitorsNamed.push(competitor);
  }

  let sentiment = 'neutral';
  if (brandNamed) {
    const roll = rng.next();
    sentiment = roll < 0.66 + 0.1 * progress ? 'positive' : roll > 0.93 ? 'negative' : 'neutral';
  }

  let named = rng
    .shuffle(competitorsNamed)
    .map((c) => ({ key: c.key, name: c.name, trait: rng.pick(c.traits) }));
  if (script?.lead) {
    named = [
      ...named.filter((c) => c.key === script.lead),
      ...named.filter((c) => c.key !== script.lead),
    ];
  }

  let brandPosition = null;
  if (brandNamed) {
    rng.pick(BRAND_TRAITS[sentiment]);
    let at;
    if (script?.brand === 'first') at = 0;
    else if (script?.brand === 'third') at = 2;
    else at = rng.chance(0.25 + 0.35 * progress) ? 0 : rng.int(0, named.length);
    brandPosition = at + 1;
  }

  const sources = answerSources(prompt, platform, { brandNamed, competitorsNamed, progress }, rng);

  return {
    brandNamed,
    brandPosition,
    sentiment,
    competitorKeys: competitorsNamed.map((c) => c.key),
    sources,
  };
}

function round2(value) {
  return Number(value.toFixed(2));
}

function dayKeyFor(daysAgo) {
  if (daysAgo <= SPAN_DAYS && daysAgo % RUN_EVERY_DAYS === 0) {
    return String(RUNS - 1 - daysAgo / RUN_EVERY_DAYS);
  }
  return `d${daysAgo}`;
}

function isoDateUtc(ms) {
  return new Date(ms).toISOString().slice(0, 10);
}

function escapeCsvCell(value) {
  const str = value === null || value === undefined ? '' : String(value);
  if (/[",\n\r]/.test(str)) {
    return `"${str.replaceAll('"', '""')}"`;
  }
  return str;
}

/**
 * Generates the aggregate monthly dataset rows sorted chronologically by
 * `(date, platform)`.
 *
 * @param {string} [endDate] - ISO date (`YYYY-MM-DD`) of the final tracked day.
 */
export function buildOpenDatasetRows(endDate = DEFAULT_END_DATE) {
  const endMs = Date.parse(`${endDate}T00:00:00.000Z`);
  if (!Number.isFinite(endMs)) {
    throw new Error(`Invalid end date: ${endDate}`);
  }

  const rows = [];
  for (let offset = TRACKED_DAYS - 1; offset >= 0; offset -= 1) {
    const daysAgo = offset;
    const date = isoDateUtc(endMs - daysAgo * DAY_MS);
    const seed = dayKeyFor(daysAgo);
    const progress = Math.max(0, SPAN_DAYS - daysAgo) / SPAN_DAYS;

    for (const platform of PLATFORMS) {
      let brandMentionedCount = 0;
      let competitorMentions = 0;
      let positionSum = 0;
      let sentimentPositive = 0;
      let sentimentNeutral = 0;
      let sentimentNegative = 0;
      const citationCounts = {
        brand: 0,
        competitor: 0,
        editorial: 0,
        review: 0,
        forum: 0,
      };
      const competitorHits = {
        northbound: 0,
        kettle: 0,
        ritual: 0,
        daybreak: 0,
      };

      for (const prompt of PROMPTS) {
        const answer = simulateAnswer(prompt, platform, { seed, daysAgo, progress });
        if (answer.brandNamed) {
          brandMentionedCount += 1;
          positionSum += answer.brandPosition;
          if (answer.sentiment === 'positive') sentimentPositive += 1;
          else if (answer.sentiment === 'negative') sentimentNegative += 1;
          else sentimentNeutral += 1;
        }
        competitorMentions += answer.competitorKeys.length;
        for (const key of answer.competitorKeys) {
          competitorHits[key] += 1;
        }
        for (const source of answer.sources) {
          citationCounts[source.sourceClass] += 1;
        }
      }

      const answersCount = PROMPTS.length;
      const totalBrandMentions = brandMentionedCount + competitorMentions;
      const citationsTotal =
        citationCounts.brand +
        citationCounts.competitor +
        citationCounts.editorial +
        citationCounts.review +
        citationCounts.forum;

      rows.push({
        date,
        platform: platform.id,
        brand: BRAND.name,
        brand_domain: BRAND.domain,
        prompt_count: answersCount,
        answers_count: answersCount,
        brand_mentioned_count: brandMentionedCount,
        visibility_pct: round2((brandMentionedCount / answersCount) * 100),
        brand_mentions: brandMentionedCount,
        competitor_mentions: competitorMentions,
        total_brand_mentions: totalBrandMentions,
        share_of_voice_pct:
          totalBrandMentions > 0 ? round2((brandMentionedCount / totalBrandMentions) * 100) : 0,
        avg_brand_position:
          brandMentionedCount > 0 ? round2(positionSum / brandMentionedCount) : '',
        sentiment_positive: sentimentPositive,
        sentiment_neutral: sentimentNeutral,
        sentiment_negative: sentimentNegative,
        citations_total: citationsTotal,
        citations_brand: citationCounts.brand,
        citations_competitor: citationCounts.competitor,
        citations_editorial: citationCounts.editorial,
        citations_review: citationCounts.review,
        citations_forum: citationCounts.forum,
        northbound_visibility_pct: round2((competitorHits.northbound / answersCount) * 100),
        kettle_visibility_pct: round2((competitorHits.kettle / answersCount) * 100),
        ritual_visibility_pct: round2((competitorHits.ritual / answersCount) * 100),
        daybreak_visibility_pct: round2((competitorHits.daybreak / answersCount) * 100),
      });
    }
  }

  return rows;
}

/**
 * Serializes dataset rows to RFC 4180 CSV with trailing newline.
 */
export function serializeCsv(rows) {
  const header = CSV_COLUMNS.join(',');
  const lines = rows.map((row) => CSV_COLUMNS.map((col) => escapeCsvCell(row[col])).join(','));
  return `${[header, ...lines].join('\n')}\n`;
}

function parseArgs(argv) {
  let outputPath = DEFAULT_OUTPUT_PATH;
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--output' || arg === '-o') {
      const next = argv[i + 1];
      if (!next) {
        throw new Error(`Missing path after ${arg}`);
      }
      outputPath = resolve(process.cwd(), next);
      i += 1;
    } else if (arg.startsWith('--output=')) {
      const value = arg.slice('--output='.length);
      if (!value) {
        throw new Error('Missing path after --output=');
      }
      outputPath = resolve(process.cwd(), value);
    } else if (arg === '--help' || arg === '-h') {
      console.log('Usage: node scripts/open-dataset.mjs [--output <path>]');
      process.exit(0);
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }
  return { outputPath };
}

function main() {
  const { outputPath } = parseArgs(process.argv.slice(2));
  const rows = buildOpenDatasetRows(DEFAULT_END_DATE);
  const csv = serializeCsv(rows);
  mkdirSync(dirname(outputPath), { recursive: true });
  writeFileSync(outputPath, csv, 'utf8');
  console.log(`Wrote ${rows.length} rows to ${outputPath}`);
}

const isMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  main();
}
