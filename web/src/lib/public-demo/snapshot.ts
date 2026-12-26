import type { ActionCategory } from '@/lib/action-center/registry';
import type { PriorityLevel } from '@/lib/action-center/priority';
import type { SourceClass } from '@/lib/citations/classes';
import brewline from './snapshots/brewline.json';

/**
 * The public demo's sample data (#3839). server/src/scripts/build-public-demo.js
 * writes each file under snapshots/ from the demo brand's scripted data; the
 * server's public-snapshot.test.js keeps the file and the script the same.
 * Nothing here reads a database, a session or the server.
 *
 * Another sample brand is another file with an entry in SNAPSHOTS.
 */

export type DemoPeriod = 1 | 7 | 30;
export const DEMO_PERIODS: readonly DemoPeriod[] = [1, 7, 30];

export interface DemoFigures {
  answers: number;
  /** Answers that name the brand. */
  mentions: number;
  /** Answers that cite the brand's site. */
  citations: number;
  /** Visibility, 0–100. */
  score: number;
}

export interface DemoPeriodData {
  brand: DemoFigures;
  /** The same days just before; null where the sample has no older data. */
  before: DemoFigures | null;
  shareOfVoice: number;
  shareOfVoiceBefore: number | null;
  competitors: { key: string; score: number; mentions: number; scoreBefore: number | null }[];
  platforms: (DemoFigures & { id: string; scoreBefore: number | null })[];
  prompts: (DemoFigures & { key: string; scoreBefore: number | null })[];
  citations: {
    total: number;
    domains: {
      domain: string;
      citations: number;
      answers: number;
      platforms: string[];
      sourceClass: SourceClass;
    }[];
    pages: {
      url: string;
      title: string;
      citations: number;
      answers: number;
      platforms: string[];
    }[];
  };
}

export interface DemoAction {
  kind: string;
  category: ActionCategory;
  status: 'new' | 'in_progress' | 'completed';
  priorityScore: number;
  priorityLevel: PriorityLevel;
  stepsDone: number;
  stepsTotal: number;
  /** Days since it last changed, counted back from today. */
  daysAgo: number;
  /** What its title is written from (lib/action-center/display.ts). */
  payload: Record<string, unknown>;
}

export interface PublicDemoSnapshot {
  version: number;
  key: string;
  sector: string;
  brand: { name: string; domain: string; logoUrl: string };
  platforms: string[];
  topics: { key: string; name: string }[];
  prompts: { key: string; text: string; topic: string }[];
  competitors: { key: string; name: string; domain: string; logoUrl: string }[];
  /** Each site's logo, by domain: files of this app, never fetched from elsewhere. */
  sites: Record<string, string>;
  periods: Record<DemoPeriod, DemoPeriodData>;
  /** Oldest first; `scores` is keyed `you` and by competitor key. */
  trend: { daysAgo: number; answers: number; scores: Record<string, number> }[];
  actions: DemoAction[];
}

/** JSON types a fixed word as any string; snapshot.test.ts checks the file against this shape. */
const SNAPSHOTS = {
  brewline: brewline as unknown as PublicDemoSnapshot,
} as const;

export type PublicDemoKey = keyof typeof SNAPSHOTS;

export function publicDemoSnapshot(key: PublicDemoKey = 'brewline'): PublicDemoSnapshot {
  return SNAPSHOTS[key];
}

/** You and every competitor of one period, strongest first. */
export interface DemoRank {
  key: string;
  name: string;
  logoUrl: string;
  own: boolean;
  mentions: number;
  score: number;
  scoreBefore: number | null;
}

export function demoRanking(snapshot: PublicDemoSnapshot, period: DemoPeriod): DemoRank[] {
  const data = snapshot.periods[period];
  const own: DemoRank = {
    key: 'you',
    name: snapshot.brand.name,
    logoUrl: snapshot.brand.logoUrl,
    own: true,
    mentions: data.brand.mentions,
    score: data.brand.score,
    scoreBefore: data.before?.score ?? null,
  };
  const rivals = snapshot.competitors.flatMap(({ key, name, logoUrl }) => {
    const row = data.competitors.find((c) => c.key === key);
    return row ? [{ ...row, name, logoUrl, own: false }] : [];
  });
  return [own, ...rivals].sort((a, b) => b.score - a.score);
}

/** The UTC day `daysAgo` before `today` ('YYYY-MM-DD'), the same way. */
export function demoDay(today: string, daysAgo: number): string {
  const at = new Date(`${today}T00:00:00Z`);
  at.setUTCDate(at.getUTCDate() - daysAgo);
  return at.toISOString().slice(0, 10);
}
