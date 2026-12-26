import type { ReadinessFix, ReadinessLevelKey, SiteReadiness } from './agent-readiness';

/**
 * Two sites' agent readiness side by side (#3848; server
 * lib/public-readiness/compare.js), through our own /api/public/ routes, and
 * what the first site has to fix. A plain module: the page, its preview image
 * and robots.ts read it.
 */

export const COMPARISON_API = '/api/public/agent-readiness/compare';

export interface ReadinessCheck extends Partial<ReadinessFix> {
  key: string;
  level: ReadinessLevelKey;
  /** `fail` keeps the site from its level; `warn` doesn't. */
  status: 'pass' | 'warn' | 'fail' | 'na';
}

interface SideBase {
  domain: string;
  checkedAt: string;
}
export type ReadSide = SideBase &
  Pick<SiteReadiness, 'level' | 'of' | 'levels'> & { checks: ReadinessCheck[] };
export type UnreadSide = SideBase & { reason: string; to?: string };
export type Side = ReadSide | UnreadSide;

export const isRead = (side: Side): side is ReadSide => !('reason' in side);

export interface Comparison {
  code: 'ready';
  /** What its link opens it by, until `keptUntil`; none when it couldn't be kept. */
  id?: string;
  keptUntil?: string;
  site: Side;
  rival: Side;
}

/** The days the two sites were checked on, the earlier first: often the same. */
export function checkedBetween({ site, rival }: Comparison): [Date, Date] {
  const [a, b] = [new Date(site.checkedAt), new Date(rival.checkedAt)];
  return a <= b ? [a, b] : [b, a];
}

export type CompareAnswer =
  | Comparison
  | { code: 'invalid'; field?: 'site' | 'rival' }
  | { code: 'hidden'; domain: string }
  | { code: 'visitor_limit'; retryAfter: number }
  | { code: 'same' | 'gone' | 'daily_limit' | 'busy' | 'error' };

const CODES = 'ready invalid same gone hidden visitor_limit daily_limit busy'.split(' ');

const ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
export const isComparisonId = (id: unknown): id is string => typeof id === 'string' && ID.test(id);

/** Where a comparison's preview image is. */
export const comparisonImage = (id: string) => `${COMPARISON_API}/${id}/image`;

async function ask(path: string, init: RequestInit): Promise<CompareAnswer> {
  try {
    const res = await fetch(path, { ...init, credentials: 'omit' });
    const answer = (await res.json()) as CompareAnswer;
    return CODES.includes(answer?.code) ? answer : { code: 'error' };
  } catch {
    return { code: 'error' };
  }
}

export const compareReadiness = (site: string, rival: string) =>
  ask(COMPARISON_API, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ site, rival }),
  });

/** A kept comparison, by its link: neither site is read again. */
export const openComparison = async (id: string): Promise<CompareAnswer> =>
  isComparisonId(id) ? ask(`${COMPARISON_API}/${id}`, { method: 'GET' }) : { code: 'gone' };

export interface FixPlan {
  /**
   * What the fixes bring: `pass`, a level above the other site's; `match`,
   * its level, when none above it applies here; `level`, only the next one.
   */
  goal: 'pass' | 'match' | 'level';
  /** Where the site stands now against the other; null when that one wasn't read. */
  now: 'ahead' | 'even' | 'behind' | null;
  /** The level the site is on once all of them are done. */
  level: number;
  fixes: ReadinessFix[];
}

/**
 * What a site has to fix to get past the other, or to its own next level when
 * it is ahead or even: every failed check up to that level, as each level
 * needs all those below it. Null when it has every level that applies to it.
 * Only `buyable`, the last level, can be one that doesn't apply, so the two
 * sites' level numbers mean the same.
 */
export function fixPlan(site: ReadSide, rival: Side): FixPlan | null {
  if (site.level >= site.of) return null;
  const other = isRead(rival) ? rival.level : null;
  const now =
    other === null ? null : site.level > other ? 'ahead' : site.level === other ? 'even' : 'behind';
  const next = site.level + 1;
  let goal: FixPlan['goal'] = 'level';
  let target = next;
  if (now === 'behind' && other !== null) {
    if (other < site.of) [goal, target] = ['pass', other + 1];
    else if (other === site.of) [goal, target] = ['match', other];
  }
  const within = site.levels
    .filter((l) => l.status !== 'na')
    .slice(0, target)
    .map((l) => l.key);
  const failing = site.checks.filter((c) => c.status === 'fail' && within.includes(c.level));
  // Levels already done above the target come with it.
  const reached = site.levels.filter((l) => l.status !== 'na').slice(target);
  const open = reached.findIndex((l) => l.status === 'open');
  return {
    goal,
    now,
    level: target + (open < 0 ? reached.length : open),
    fixes: failing.map((c) => ({
      code: c.code ?? '',
      params: c.params ?? {},
      page: c.page ?? '/',
    })),
  };
}
