// @vitest-environment node
import { existsSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { ACTION_CATEGORIES } from '@/lib/action-center/registry';
import { isPriorityLevel } from '@/lib/action-center/priority';
import { SOURCE_CLASSES } from '@/lib/citations/classes';
import { isPublicDemoPath } from './path';
import { DEMO_PERIODS, demoDay, demoRanking, publicDemoSnapshot } from './snapshot';

const PUBLIC = path.resolve(__dirname, '../../../public');
const snapshot = publicDemoSnapshot();

describe('the public demo snapshot', () => {
  it('has the words its type promises, which JSON cannot', () => {
    for (const action of snapshot.actions) {
      expect(ACTION_CATEGORIES).toContain(action.category);
      expect(isPriorityLevel(action.priorityLevel)).toBe(true);
      expect(['new', 'in_progress', 'completed']).toContain(action.status);
    }
    for (const period of DEMO_PERIODS) {
      for (const d of snapshot.periods[period].citations.domains) {
        expect(SOURCE_CLASSES).toContain(d.sourceClass);
      }
    }
  });

  it("shows only this app's own pictures", () => {
    const logos = [
      snapshot.brand.logoUrl,
      ...snapshot.competitors.map((c) => c.logoUrl),
      ...Object.values(snapshot.sites),
    ];
    for (const logo of logos) expect(existsSync(path.join(PUBLIC, logo)), logo).toBe(true);
  });

  it('ranks the brand among its competitors, strongest first', () => {
    for (const period of DEMO_PERIODS) {
      const ranking = demoRanking(snapshot, period);
      expect(ranking).toHaveLength(snapshot.competitors.length + 1);
      expect(ranking.filter((r) => r.own)).toHaveLength(1);
      expect(ranking.map((r) => r.score)).toEqual(
        ranking.map((r) => r.score).sort((a, b) => b - a),
      );
    }
  });

  it('counts its days back from the day it is given', () => {
    expect(demoDay('2027-03-01', 0)).toBe('2027-03-01');
    expect(demoDay('2027-03-01', 1)).toBe('2027-02-28');
    expect(demoDay('2027-01-01', 29)).toBe('2026-12-03');
  });
});

describe('isPublicDemoPath', () => {
  it('is the demo page and nothing that only looks like it', () => {
    expect(['/demo', '/demo/', '/en/demo'].every(isPublicDemoPath)).toBe(true);
    expect(['/', '/demos', '/dashboard/demo', '/sign-up', null].some(isPublicDemoPath)).toBe(false);
  });
});
