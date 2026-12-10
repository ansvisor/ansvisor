import { describe, expect, it } from 'vitest';
import { PLAYBOOKS, allPlaybookKeys, optionFor } from './definitions';
import { SITE_TYPES } from '@/lib/content/page-types';
import {
  buildPlaybook,
  evaluateRule,
  winsComplete,
  type PlaybookFacts,
  type PlaybookRecord,
} from './state';

const NOW = new Date('2026-12-10T12:00:00Z');

const facts = (over: Partial<PlaybookFacts> = {}): PlaybookFacts => ({
  catalogSynced: false,
  firstVisit: false,
  gsc: false,
  ga: false,
  hubspot: false,
  promptLocationsUsed: 0,
  promptLocationLimit: 250,
  brandPrompts: 0,
  competitors: 0,
  kpis: false,
  topics: 0,
  firstAnswerAt: null,
  opened: {},
  drafts: [],
  audits: 0,
  agentRuns: 0,
  ...over,
});

const started = (option: string, startedAt = '2026-12-04T09:00:00Z'): PlaybookRecord => ({
  option,
  startedAt,
  baseline: { prompts: 40 },
});

describe('the playbooks', () => {
  it('give every site type three options, each with first wins and a measured end', () => {
    for (const type of SITE_TYPES) {
      const pb = PLAYBOOKS[type];
      expect(pb.options).toHaveLength(3);
      // Shared steps set up and gather data; the AI Traffic snippet waits for grow.
      expect(
        pb.shared.every((s) => s.phase === 'setup' || s.phase === 'data' || s.key === 'snippet'),
      ).toBe(true);
      expect(pb.shared.find((s) => s.key === 'snippet')?.phase).toBe('grow');
      for (const o of pb.options) {
        expect(o.steps.some((s) => s.phase === 'win')).toBe(true);
        expect(o.steps.at(-1)?.done).toMatchObject({ kind: 'day', day: 14 });
      }
    }
  });

  it('key every step and option once, as the records (00584) allow', () => {
    const { options, steps } = allPlaybookKeys();
    const keys = [...options, ...steps];
    expect(keys.every((k) => /^[a-z_]{1,40}$/.test(k))).toBe(true);
    expect(new Set(options).size).toBe(options.length);
    // Within a playbook, a key is one step; across types a shared key is the
    // same kind of step (a brand has one type, so its record means one thing).
    const seen = new Map<string, { phase: string; owner: string; kind: string }>();
    for (const pb of Object.values(PLAYBOOKS)) {
      const own = [...pb.shared, ...pb.options.flatMap((o) => o.steps)];
      for (const o of pb.options) {
        const keys = [...pb.shared, ...o.steps].map((x) => x.key);
        expect(new Set(keys).size).toBe(keys.length);
      }
      for (const s of own) {
        const shape = { phase: s.phase, owner: s.owner, kind: s.done.kind };
        if (seen.has(s.key)) expect(seen.get(s.key)).toEqual(shape);
        seen.set(s.key, shape);
      }
    }
  });

  it('give every step a way to do it but the wait, with one main button', () => {
    for (const pb of Object.values(PLAYBOOKS))
      for (const s of [...pb.shared, ...pb.options.flatMap((o) => o.steps)]) {
        if (s.owner === 'auto') {
          expect(s.actions).toEqual([]);
          continue;
        }
        expect(s.actions.filter((a) => a.primary)).toHaveLength(1);
      }
  });

  it('find an option by its key in its own type only', () => {
    expect(optionFor('ecommerce', 'shelf')?.goal).toBe('shelf_share');
    expect(optionFor('b2b', 'shelf')).toBeNull();
    expect(optionFor('b2b', null)).toBeNull();
  });
});

describe('a step rule', () => {
  it('reads the KPIs and topics Getting started set up', () => {
    expect(evaluateRule({ kind: 'kpis' }, facts(), null, NOW).done).toBe(false);
    expect(evaluateRule({ kind: 'kpis' }, facts({ kpis: true }), null, NOW).done).toBe(true);
    expect(evaluateRule({ kind: 'topics', min: 3 }, facts({ topics: 2 }), null, NOW)).toEqual({
      done: false,
      progress: { value: 2, target: 3 },
    });
    expect(evaluateRule({ kind: 'topics', min: 3 }, facts({ topics: 4 }), null, NOW).done).toBe(
      true,
    );
  });

  it('fills the prompt quota at 80% of the plan, or 25 prompts with no limit', () => {
    const rule = { kind: 'prompts_quota', share: 0.8 } as const;
    expect(evaluateRule(rule, facts({ promptLocationsUsed: 142 }), null, NOW)).toEqual({
      done: false,
      progress: { value: 142, target: 200 },
    });
    expect(evaluateRule(rule, facts({ promptLocationsUsed: 200 }), null, NOW).done).toBe(true);
    expect(
      evaluateRule(rule, facts({ promptLocationLimit: null, brandPrompts: 25 }), null, NOW),
    ).toEqual({ done: true, progress: { value: 25, target: 25 } });
  });

  it('waits the first week from the first answer', () => {
    const rule = { kind: 'data_days', days: 7 } as const;
    expect(evaluateRule(rule, facts(), null, NOW)).toEqual({
      done: false,
      waiting: true,
      progress: { value: 0, target: 7 },
    });
    expect(evaluateRule(rule, facts({ firstAnswerAt: '2026-12-07T12:00:00Z' }), null, NOW)).toEqual(
      {
        done: false,
        waiting: true,
        progress: { value: 3, target: 7 },
      },
    );
    expect(
      evaluateRule(rule, facts({ firstAnswerAt: '2026-12-01T00:00:00Z' }), null, NOW).done,
    ).toBe(true);
  });

  it("counts drafts of the step's page types only", () => {
    const rule = {
      kind: 'drafts',
      method: 'optimize',
      min: 2,
      pageTypes: ['product_page'],
    } as const;
    const drafts = [
      { method: 'optimize', pageType: 'product_page' },
      { method: 'create', pageType: 'product_page' },
      { method: 'optimize', pageType: 'blog_post' },
      { method: 'optimize', pageType: null },
    ] as const;
    expect(evaluateRule(rule, facts({ drafts }), null, NOW)).toEqual({
      done: false,
      progress: { value: 1, target: 2 },
    });
    // No page types: every draft of the method.
    expect(
      evaluateRule({ kind: 'drafts', method: 'optimize', min: 3 }, facts({ drafts }), null, NOW)
        .done,
    ).toBe(true);
  });

  it('counts the prompts added since the start', () => {
    const rule = { kind: 'prompts_added', min: 30 } as const;
    expect(
      evaluateRule(rule, facts({ brandPrompts: 55 }), started('category'), NOW).progress,
    ).toEqual({
      value: 15,
      target: 30,
    });
    // Before a start nothing is added yet.
    expect(evaluateRule(rule, facts({ brandPrompts: 55 }), null, NOW).progress?.value).toBe(0);
  });

  it('measures on day 14 only, with the report opened from the step then', () => {
    const rule = { kind: 'day', day: 14 } as const;
    const record = started('shelf', '2026-11-20T09:00:00Z'); // day 14 = 2026-12-03 09:00
    const opened = (at: string) => ({ assigneeId: null, skippedAt: null, openedAt: at });
    expect(evaluateRule(rule, facts(), record, NOW, opened('2026-11-25T00:00:00Z')).done).toBe(
      false,
    );
    expect(evaluateRule(rule, facts(), record, NOW, opened('2026-12-05T00:00:00Z')).done).toBe(
      true,
    );
    expect(evaluateRule(rule, facts(), record, NOW).done).toBe(false);
    expect(evaluateRule(rule, facts(), null, NOW, opened('2026-12-05T00:00:00Z')).done).toBe(false);
  });
});

describe('buildPlaybook', () => {
  const store = facts({
    catalogSynced: true,
    firstVisit: true,
    promptLocationsUsed: 142,
    competitors: 4,
    kpis: false,
    topics: 0,
    firstAnswerAt: '2026-12-07T12:00:00Z',
  });

  it('shows the given option before a start, with nothing of the day', () => {
    const pb = buildPlaybook({
      type: 'ecommerce',
      record: null,
      facts: store,
      steps: {},
      shown: 'rival',
      now: NOW,
    });
    expect([pb.started, pb.day, pb.option.key]).toEqual([false, null, 'rival']);
  });

  it('works out each step from the data, and the next to do', () => {
    const pb = buildPlaybook({
      type: 'ecommerce',
      record: started('shelf'),
      facts: store,
      steps: {},
      now: NOW,
    });
    const states = Object.fromEntries(
      pb.phases.flatMap((p) => p.steps).map((s) => [s.key, s.state]),
    );
    expect(states).toMatchObject({
      feed: 'done',
      snippet: 'done',
      google: 'open',
      prompts: 'open',
      competitors: 'open',
      first_week: 'waiting',
      see_shelf: 'open',
      shelf_product_pages: 'open',
      // Growing waits for the first wins.
      shelf_why_not: 'later',
      shelf_agent: 'later',
      shelf_measure: 'later',
    });
    expect([pb.day, pb.complete, pb.total, pb.next?.key]).toEqual([7, 2, 16, 'google']);
    expect(pb.phases.map((p) => [p.phase, p.complete, p.steps.length])).toEqual([
      ['setup', 1, 6],
      ['data', 0, 2],
      ['win', 0, 4],
      ['grow', 1, 4],
    ]);
  });

  it('keeps the AI Traffic snippet for later: never the next step on day one, and skippable', () => {
    // A new brand: nothing set up, no AI visit yet.
    const fresh = facts({ firstAnswerAt: null });
    const pb = buildPlaybook({
      type: 'b2b',
      record: started('compare'),
      facts: fresh,
      steps: {},
      now: NOW,
    });
    const snippet = pb.phases.flatMap((p) => p.steps).find((s) => s.key === 'snippet')!;
    expect(snippet).toMatchObject({ phase: 'grow', state: 'later' });
    expect(pb.next?.key).not.toBe('snippet');
    expect(pb.phases[0].steps.map((s) => s.key)).not.toContain('snippet');
    // Skipped, it counts as complete, as every step does.
    const skipped = buildPlaybook({
      type: 'b2b',
      record: started('compare'),
      facts: fresh,
      steps: { snippet: { assigneeId: null, skippedAt: '2026-12-08T00:00:00Z', openedAt: null } },
      now: NOW,
    });
    expect(skipped.complete).toBe(pb.complete + 1);
  });

  it('counts a skipped step complete and keeps its assignee', () => {
    const pb = buildPlaybook({
      type: 'ecommerce',
      record: started('shelf'),
      facts: store,
      steps: {
        google: { assigneeId: null, skippedAt: '2026-12-05T00:00:00Z', openedAt: null },
        prompts: { assigneeId: 'u1', skippedAt: null, openedAt: null },
      },
      now: NOW,
    });
    const steps = pb.phases.flatMap((p) => p.steps);
    expect(steps.find((s) => s.key === 'google')?.state).toBe('skipped');
    expect(steps.find((s) => s.key === 'prompts')?.assigneeId).toBe('u1');
    expect([pb.complete, pb.next?.key]).toEqual([3, 'prompts']);
  });

  it('keeps the steps done when the goal changes, and falls back on an unknown option', () => {
    const shelf = buildPlaybook({
      type: 'ecommerce',
      record: started('shelf'),
      facts: store,
      steps: {},
      now: NOW,
    });
    const rival = buildPlaybook({
      type: 'ecommerce',
      record: started('rival'),
      facts: store,
      steps: {},
      now: NOW,
    });
    expect(rival.phases[0]).toEqual(shelf.phases[0]);
    expect(rival.option.key).toBe('rival');
    const unknown = buildPlaybook({
      type: 'b2b',
      record: started('shelf'),
      facts: store,
      steps: {},
      now: NOW,
    });
    expect(unknown.option.key).toBe('compare');
  });

  it('opens the grow steps once the first wins are complete', () => {
    const wins = facts({
      ...store,
      opened: { competitors: '2026-12-06T00:00:00Z', citations: '2026-12-06T00:00:00Z' },
      drafts: [{ method: 'create', pageType: 'comparison' }],
    });
    const pb = buildPlaybook({
      type: 'ecommerce',
      record: started('rival'),
      facts: wins,
      steps: {},
      now: NOW,
    });
    // The snippet (done here: an AI visit came) and the goal's own grow steps.
    expect(pb.phases[3].steps.map((s) => [s.key, s.state])).toEqual([
      ['snippet', 'done'],
      ['rival_agent', 'open'],
      ['rival_measure', 'open'],
    ]);
  });
});

describe('winsComplete', () => {
  const phases = (complete: number, total: number) => [
    { phase: 'win' as const, complete, steps: Array.from({ length: total }) },
  ];
  it('is true once every first-win step is done or skipped', () => {
    expect(winsComplete({ phases: phases(4, 4) as never })).toBe(true);
    expect(winsComplete({ phases: phases(3, 4) as never })).toBe(false);
    expect(winsComplete({ phases: [] })).toBe(false);
  });
});
