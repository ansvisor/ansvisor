// @vitest-environment node
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { LOCALES } from '@/i18n/locales';
import type { ReadinessLevelKey } from './agent-readiness';
import { checkedBetween, fixPlan, isComparisonId, type ReadSide } from './compare-readiness';

const KEYS: ReadinessLevelKey[] = ['reachable', 'findable', 'readable', 'usable', 'buyable'];

/** A site with this many failed checks on each level; null for a level that doesn't apply. */
function site(...failed: (number | null)[]): ReadSide {
  const applying = failed.filter((n) => n !== null);
  const firstOpen = applying.findIndex((n) => n > 0);
  return {
    domain: 'brewline.example',
    checkedAt: '2026-12-25T10:00:00Z',
    level: firstOpen < 0 ? applying.length : firstOpen,
    of: applying.length,
    levels: KEYS.map((key, i) => ({
      key,
      status: failed[i] === null ? 'na' : failed[i] ? 'open' : 'done',
    })),
    checks: KEYS.flatMap((level, i) => [
      { key: `${level}-warn`, level, status: 'warn' as const, code: `${level}_warn` },
      ...Array.from({ length: failed[i] ?? 0 }, (_, n) => ({
        key: `${level}-${n}`,
        level,
        status: 'fail' as const,
        code: `${level}_${n}`,
        params: {},
        page: '/',
      })),
    ]),
  };
}
const codes = (plan: ReturnType<typeof fixPlan>) => plan?.fixes.map((f) => f.code);

/** The site once a plan's fixes are done, levelled as the server levels it. */
function done(own: ReadSide, plan: NonNullable<ReturnType<typeof fixPlan>>): number {
  const left = own.checks.filter(
    (c) => c.status === 'fail' && !plan.fixes.some((f) => f.code === c.code),
  );
  const applying = own.levels.filter((l) => l.status !== 'na');
  const open = applying.findIndex((l) => left.some((c) => c.level === l.key));
  return open < 0 ? applying.length : open;
}

describe('fixPlan', () => {
  it('names every fix up to the level above the other site’s', () => {
    const plan = fixPlan(site(0, 0, 0, 2, 1), site(0, 0, 0, 0, 1));
    expect(plan).toMatchObject({ goal: 'pass', now: 'behind', level: 5 });
    expect(codes(plan)).toEqual(['usable_0', 'usable_1', 'buyable_0']);
  });

  it('only says catch up when no level above the other’s is left', () => {
    expect(fixPlan(site(0, 0, 0, 2, 1), site(0, 0, 0, 0, 0))).toMatchObject({
      goal: 'match',
      level: 5,
    });
    // It sells nothing: level 4 is its last, and the other site is on it.
    expect(fixPlan(site(0, 0, 0, 1, null), site(0, 0, 0, 0, 1))).toMatchObject({
      goal: 'match',
      level: 4,
    });
  });

  it('names its own next level when it can’t reach the other’s', () => {
    const plan = fixPlan(site(0, 1, 0, 1, null), site(0, 0, 0, 0, 0));
    expect(plan).toMatchObject({ goal: 'level', now: 'behind', level: 3 });
    expect(codes(plan)).toEqual(['findable_0']);
  });

  it('names its own next level when ahead, even, or the other wasn’t read', () => {
    const own = site(0, 0, 0, 1, 1);
    expect(fixPlan(own, site(0, 1, 0, 0, 0))).toMatchObject({
      goal: 'level',
      now: 'ahead',
      level: 4,
    });
    expect(fixPlan(own, site(0, 0, 0, 3, 0))).toMatchObject({ now: 'even', level: 4 });
    const unread = { domain: 'northbound.example', checkedAt: '', reason: 'timeout' };
    expect(fixPlan(own, unread)).toMatchObject({ goal: 'level', now: null, level: 4 });
  });

  it('has nothing to fix on a site with every level that applies', () => {
    expect(fixPlan(site(0, 0, 0, 0, null), site(0, 0, 0, 0, 0))).toBeNull();
    expect(fixPlan(site(0, 0, 0, 0, 0), site(1, 0, 0, 0, 0))).toBeNull();
  });

  it('is true of every pair: the level it names is the one reached, above or even as said', () => {
    const sites: ReadSide[] = [];
    for (let bits = 0; bits < 32; bits += 1) {
      const failed = KEYS.map((_, i) => (bits >> i) & 1);
      sites.push(site(...failed));
      if (!failed[4]) sites.push(site(...failed.slice(0, 4), null));
    }
    for (const own of sites) {
      for (const rival of sites) {
        const plan = fixPlan(own, rival);
        if (!plan) {
          expect(own.level).toBe(own.of);
          continue;
        }
        expect(plan.fixes.length).toBeGreaterThan(0);
        expect(done(own, plan)).toBe(plan.level);
        if (plan.goal === 'pass') expect(plan.level).toBeGreaterThan(rival.level);
        if (plan.goal === 'match') expect(plan.level).toBe(rival.level);
        if (plan.now === 'even') expect(plan.level).toBeGreaterThan(rival.level);
        // Said to be out of reach only when it is.
        if (plan.now === 'behind' && plan.goal === 'level') {
          expect(own.of).toBeLessThan(rival.level);
        }
      }
    }
  });
});

it('takes a comparison’s id and nothing else', () => {
  expect(isComparisonId('8d6f0f3e-6f5b-4f0e-9f0a-2f4f1d3c5b7a')).toBe(true);
  for (const id of ['', '../x', '8d6f0f3e-6f5b-4f0e-9f0a-2f4f1d3c5b7a/', ['a'], undefined]) {
    expect(isComparisonId(id)).toBe(false);
  }
});

it('puts the earlier check first', () => {
  const at = (checkedAt: string) => ({ domain: 'a.example', checkedAt, reason: 'timeout' });
  const [from, to] = checkedBetween({
    code: 'ready',
    site: at('2026-12-25T09:00:00Z'),
    rival: at('2026-12-24T23:00:00+00:00'),
  });
  expect(from < to).toBe(true);
});

describe('compareTool messages', () => {
  type Tree = { [key: string]: Tree | string };
  const flat = (tree: Tree, at = ''): [string, string][] =>
    Object.entries(tree).flatMap(([key, value]) =>
      typeof value === 'string' ? [[`${at}${key}`, value]] : flat(value, `${at}${key}.`),
    );
  const file = (locale: string) =>
    JSON.parse(
      readFileSync(path.resolve(__dirname, `../../../messages/${locale}.json`), 'utf8'),
    ) as { compareTool: Tree };
  const argsOf = (text: string) => [
    ...new Set([...text.matchAll(/\{(\w+)(?:\}|, *plural)|<(\w+)>/g)].map((m) => m[1] ?? m[2])),
  ];

  it('are in every language, each with the values the English fills in', () => {
    const english = flat(file('en').compareTool);
    for (const locale of LOCALES.filter((l) => l !== 'en')) {
      const translated = new Map(flat(file(locale).compareTool));
      expect([...translated.keys()], locale).toEqual(english.map(([key]) => key));
      for (const [key, text] of english) {
        expect(argsOf(translated.get(key)!).sort(), `${locale} ${key}`).toEqual(
          argsOf(text).sort(),
        );
      }
    }
  });
});
