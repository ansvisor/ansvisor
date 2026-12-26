/**
 * The public demo's data (#3839): what app.ansvisor.com/demo shows to people
 * who haven't signed up. It is worked out from the demo brand's own rows in
 * memory (coreRows, actionCenterRows) and written to a file the web app ships
 * (scripts/build-public-demo.js), so that page reads no database.
 *
 * Every day is written as `daysAgo`, never as a date, so the page can count
 * back from the day it is opened and the file never goes stale. No row ids go
 * in it. `key` and `sector` are there for other sample brands to sit beside
 * Brewline later; bump PUBLIC_SNAPSHOT_VERSION when the shape changes.
 */

import { BRAND, COMPETITORS, PLATFORMS, PROMPTS, SOURCES, TOPICS } from './brewline.js';
import { actionCenterRows } from './action-center.js';
import * as S from './stats.js';

export const PUBLIC_SNAPSHOT_VERSION = 1;

/** The periods the page offers, in days, and how many days the trend goes back. */
export const SNAPSHOT_PERIODS = [1, 7, 30];
const TREND_DAYS = 30;
const TREND_WINDOW_DAYS = 7;
const TOP_PAGES = 10;

/** Any fixed brand and moment do: the sample is the same whichever they are, but for its dates. */
const SNAPSHOT_BRAND_ID = '00000000-0000-4000-8000-000000000001';
export const SNAPSHOT_NOW = new Date('2026-12-25T12:00:00.000Z');

/** The one community site among the made-up publishers. */
const FORUM = 'brewersforum.example';

/** What an action's title is written from (web lib/action-center/display.ts); nothing else is kept. */
const PAYLOAD_KEYS = [
  'targetEntity',
  'targetCount',
  'title',
  'platform',
  'topicName',
  'competitorName',
  'competitorNames',
  'yourScore',
  'competitorScore',
  'gap',
];

const logoOf = (domain) => `/demo/logos/${domain.replace(/\.example$/, '')}.svg`;
const daysBefore = (days) => new Date(SNAPSHOT_NOW.getTime() - days * S.DAY_MS);

function sourceClass(domain) {
  if (domain === BRAND.domain) return 'yours';
  if (COMPETITORS.some((c) => c.domain === domain)) return 'competitor';
  return domain === FORUM ? 'social' : 'earned';
}

/** The numbers of one set of answers, as the pages show them. */
function figures(results) {
  const s = S.brandStats(results);
  return {
    answers: s.answers,
    mentions: s.mentionAnswers,
    citations: s.citationAnswers,
    score: s.score,
  };
}

function competitorScores(results) {
  const byName = S.competitorStats(results);
  return new Map(
    COMPETITORS.map((c) => {
      const s = byName.get(c.name);
      return [c.key, { score: s?.score ?? 0, mentions: s?.mentionAnswers ?? 0 }];
    }),
  );
}

/** One period's figures; the change against the days before is null when the demo has none. */
function periodOf(ctx, days) {
  const { results, prompts, citations } = ctx.rows;
  const now = S.lastDays(results, SNAPSHOT_NOW, days);
  const hasBefore = days * 2 <= TREND_DAYS;
  const before = hasBefore ? S.lastDays(results, daysBefore(days), days) : null;

  const rivals = competitorScores(now);
  const rivalsBefore = before && competitorScores(before);
  const platformOf = new Map(now.map((r) => [r.id, r.platform]));
  const cited = citations.filter((c) => platformOf.has(c.prompt_result_id));

  const domains = new Map();
  const pages = new Map();
  const add = (map, key, citation, extra) => {
    if (!map.has(key)) map.set(key, { ...extra, count: 0, inAnswers: new Set(), on: new Set() });
    const row = map.get(key);
    row.count += 1;
    row.inAnswers.add(citation.prompt_result_id);
    row.on.add(platformOf.get(citation.prompt_result_id));
  };
  for (const c of cited) {
    add(domains, c.domain, c, { domain: c.domain });
    add(pages, c.url, c, { url: c.url, title: c.title });
  }
  const ranked = (map, name) =>
    [...map.values()]
      .sort((a, b) => b.count - a.count || (a[name] < b[name] ? -1 : 1))
      .map(({ count, inAnswers, on, ...rest }) => ({
        ...rest,
        citations: count,
        answers: inAnswers.size,
        platforms: PLATFORMS.map((p) => p.id).filter((id) => on.has(id)),
      }));

  return {
    brand: figures(now),
    before: before && figures(before),
    shareOfVoice: S.shareOfVoice(now),
    shareOfVoiceBefore: before && S.shareOfVoice(before),
    competitors: COMPETITORS.map((c) => ({
      key: c.key,
      ...rivals.get(c.key),
      scoreBefore: rivalsBefore ? rivalsBefore.get(c.key).score : null,
    })),
    platforms: PLATFORMS.map(({ id }) => {
      const on = (rows) => rows.filter((r) => r.platform === id);
      return {
        id,
        ...figures(on(now)),
        scoreBefore: before ? figures(on(before)).score : null,
      };
    }),
    prompts: PROMPTS.map((p, i) => {
      const of = (rows) => rows.filter((r) => r.prompt_id === prompts[i].id);
      return {
        key: p.key,
        ...figures(of(now)),
        scoreBefore: before ? figures(of(before)).score : null,
      };
    }),
    citations: {
      total: cited.length,
      domains: ranked(domains, 'domain').map((d) => ({ ...d, sourceClass: sourceClass(d.domain) })),
      pages: ranked(pages, 'url').slice(0, TOP_PAGES),
    },
  };
}

/** Each day's rolling score, oldest first, as Visibility's trend scores it. */
function trendOf(ctx) {
  return Array.from({ length: TREND_DAYS }, (_, i) => {
    const daysAgo = TREND_DAYS - 1 - i;
    const window = S.lastDays(ctx.rows.results, daysBefore(daysAgo), TREND_WINDOW_DAYS);
    const rivals = competitorScores(window);
    return {
      daysAgo,
      answers: window.length,
      scores: {
        you: figures(window).score,
        ...Object.fromEntries([...rivals].map(([key, r]) => [key, r.score])),
      },
    };
  });
}

function actionsOf({ actions, tasks }) {
  return actions
    .filter((a) => a.status !== 'dismissed')
    .map((a) => {
      const own = tasks.filter((t) => t.action_id === a.id);
      const payload = Object.fromEntries(
        PAYLOAD_KEYS.filter((k) => a.payload[k] !== undefined).map((k) => [k, a.payload[k]]),
      );
      // A target is named by its label; its id is a row's.
      if (Array.isArray(a.payload.targets)) {
        payload.targets = a.payload.targets.map(({ label }) => ({ label }));
      }
      return {
        kind: a.kind,
        category: a.category,
        status: a.status,
        priorityScore: a.priority_score,
        priorityLevel: a.priority_level,
        stepsDone: own.filter((t) => t.status === 'completed').length,
        stepsTotal: own.length,
        daysAgo: Math.round((SNAPSHOT_NOW - new Date(a.updated_at)) / S.DAY_MS),
        payload,
      };
    });
}

/** The public demo's snapshot of Brewline: the same every time it is built. */
export async function buildPublicSnapshot() {
  const ctx = S.demoContext(SNAPSHOT_BRAND_ID, SNAPSHOT_NOW);
  // An empty env: no install's flags change what the public demo shows.
  const actionCenter = await actionCenterRows({
    brandId: SNAPSHOT_BRAND_ID,
    now: SNAPSHOT_NOW,
    env: {},
  });
  const known = new Set([
    BRAND.domain,
    ...COMPETITORS.map((c) => c.domain),
    ...SOURCES.publishers.map((p) => p.domain),
  ]);
  return {
    version: PUBLIC_SNAPSHOT_VERSION,
    key: 'brewline',
    sector: BRAND.industry,
    brand: { name: BRAND.name, domain: BRAND.domain, logoUrl: logoOf(BRAND.domain) },
    platforms: PLATFORMS.map((p) => p.id),
    topics: TOPICS.map(({ key, name }) => ({ key, name })),
    prompts: PROMPTS.map(({ key, text, topic }) => ({ key, text, topic })),
    competitors: COMPETITORS.map(({ key, name, domain }) => ({
      key,
      name,
      domain,
      logoUrl: logoOf(domain),
    })),
    sites: Object.fromEntries([...known].map((domain) => [domain, logoOf(domain)])),
    periods: Object.fromEntries(SNAPSHOT_PERIODS.map((days) => [days, periodOf(ctx, days)])),
    trend: trendOf(ctx),
    actions: actionsOf(actionCenter),
  };
}

/** The file's text. */
export function publicSnapshotJson(snapshot) {
  return `${JSON.stringify(snapshot)}\n`;
}
