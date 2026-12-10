import { describe, expect, it, vi } from 'vitest';

// The signal registry reaches the admin client at import time, whose config
// hard-exits without SUPABASE_* env (as in CI). Nothing under test touches it.
vi.mock('../../config/supabase.js', () => ({ default: { rpc: vi.fn(), from: vi.fn() } }));
vi.mock('../logger.js', () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }));
vi.mock('../pulse/metrics.js', () => ({ computePulseMetrics: vi.fn() }));

import { loadDefinitions } from './definitions/index.js';
import { SOURCES } from './sources.js';
import { planTasks } from './tasks/plan.js';
import { NET_ACTION_PARTS, STEPS_REQUIRED, netAction } from './net-action.js';

const definitions = (await loadDefinitions()).filter((definition) => definition.enabled !== false);

const PROMPTS = [
  { id: '11111111-1111-4111-8111-111111111111', label: 'best crm for small agencies' },
  { id: '11111111-1111-4111-8111-111111111112', label: 'crm with invoicing' },
  { id: '11111111-1111-4111-8111-111111111113', label: 'crm that syncs with gmail' },
];
/** What a signal names, by the kind of thing its definition works on. */
const TARGETS = {
  prompts: PROMPTS,
  pages: [
    { id: 'https://site.example/pricing', label: 'Pricing' },
    { id: 'https://site.example/guides/crm', label: 'CRM guide' },
    { id: 'https://site.example/blog/agencies', label: 'CRM for agencies' },
  ],
  topics: [
    { id: '22222222-2222-4222-8222-222222222221', label: 'CRM for agencies' },
    { id: '22222222-2222-4222-8222-222222222222', label: 'CRM pricing' },
  ],
  competitors: [
    { id: '33333333-3333-4333-8333-333333333331', label: 'Rival One' },
    { id: '33333333-3333-4333-8333-333333333332', label: 'Rival Two' },
  ],
  sources: [
    { id: 'reviews.example', label: 'reviews.example' },
    { id: 'forum.example', label: 'forum.example' },
  ],
  queries: [
    { id: 'crm for agencies', label: 'crm for agencies' },
    { id: 'agency crm pricing', label: 'agency crm pricing' },
  ],
  platforms: [{ id: 'perplexity-web', label: 'perplexity-web' }],
  regions: [{ id: 'DE', label: 'DE' }],
};
const SITE_TYPES = ['b2b', 'ecommerce', 'b2c', 'app', null];
const ALL_SOURCES = new Set(SOURCES);

/** One open signal of each of the definition's kinds, naming `targets`. */
const signalsFor = (definition, targets) =>
  new Map(
    definition.signalKinds.map((kind, index) => [
      kind,
      [
        {
          id: `s${index}`,
          kind,
          impact: 'medium',
          payload: { targets, promptIds: PROMPTS.map((prompt) => prompt.id) },
        },
      ],
    ]),
  );

/** The action a definition would open, as generate.js plans it. */
function actionFor(definition, { count, siteType, work }) {
  const entity = definition.payload(signalsFor(definition, PROMPTS)).targetEntity;
  const byKind = signalsFor(definition, (TARGETS[entity] ?? PROMPTS).slice(0, count));
  const payload = { signalCount: 1, ...definition.payload(byKind) };
  const signals = [...byKind.values()].flat();
  const plan = planTasks(definition, {
    sources: ALL_SOURCES,
    payload,
    signals,
    // The prompts and site generate.js reads for the tasks; none when that
    // read fails, or the action names no prompts.
    work: work
      ? { prompts: PROMPTS.map((p) => ({ id: p.id, text: p.label })), siteType, pages: [] }
      : null,
  });
  return { kind: definition.id, payload, plan, signals };
}

/**
 * Kinds whose working steps don't name their targets yet (the owner's
 * "kademeli" choice, 12-10): measured on the action's created event, not
 * held for. Each comes off this list in the PR that makes its steps name its
 * target, which then enforces the check for it.
 */
const STEPS_NOT_NAMED_YET = [
  'align_search_and_ai_content',
  'capture_fanout_opportunities',
  'close_citation_gap',
  'close_competitor_gap',
  'convert_search_demand',
  'earn_third_party_citations',
  'earn_third_party_presence',
  'expand_country_visibility',
  'improve_low_ctr_pages',
  'protect_organic_on_ai_pages',
  'recover_after_competitor_gains',
  'recover_search_performance',
  'respond_to_competitor_momentum',
  'review_paid_overlap',
];

describe('every definition, through the net action rule', () => {
  const cases = definitions.flatMap((definition) =>
    SITE_TYPES.flatMap((siteType) =>
      [1, 3].flatMap((count) =>
        [true, false].map((work) => [definition.id, siteType ?? 'none', count, work, definition]),
      ),
    ),
  );

  it.each(cases)(
    '%s (site %s, %i targets, prompts read: %s) is published',
    (_id, _site, count, work, definition) => {
      const siteType = _site === 'none' ? null : _site;
      expect(netAction(actionFor(definition, { count, siteType, work })).missing).toEqual([]);
    },
  );

  it("lists the kinds whose steps don't name their target yet", () => {
    const unnamed = definitions
      .filter(
        (definition) =>
          !netAction(actionFor(definition, { count: 1, siteType: null, work: false })).named.steps,
      )
      .map((definition) => definition.id)
      .sort();
    expect(unnamed).toEqual(STEPS_NOT_NAMED_YET);
  });
});

describe('netAction', () => {
  const task = (over = {}) => ({
    taskKey: 'optimize_content',
    title: 'Answer “best crm” on /pricing',
    details: { check: 'auto', url: 'https://site.example/pricing', source: 'template' },
    ...over,
  });
  const evidence = [{ id: 's1', kind: 'sharp_drop' }];
  const prompts = { targetEntity: 'prompts', targetCount: 1, targets: [PROMPTS[0]] };

  it('publishes an action that names its targets, place, done-when and evidence', () => {
    expect(netAction({ payload: prompts, plan: [task()], signals: evidence })).toEqual({
      missing: [],
      named: { steps: true, address: true },
    });
  });

  it('holds one that names no target: a count alone names nothing', () => {
    const payload = { targetEntity: 'prompts', targetCount: 6, targets: [] };
    expect(netAction({ payload, plan: [task()], signals: evidence }).missing).toEqual(['targets']);
  });

  it('holds one with no signal behind it', () => {
    expect(netAction({ payload: prompts, plan: [task()], signals: [] }).missing).toEqual([
      'evidence',
    ]);
  });

  it('holds one with nowhere to work', () => {
    const payload = { targetEntity: 'unknown', targets: [PROMPTS[0]] };
    const plan = [task({ details: { check: 'manual', source: 'template' } })];
    expect(netAction({ payload, plan, signals: evidence }).missing).toEqual(['place']);
  });

  it('takes the answers of the prompts, topics or queries it names as its place', () => {
    const plan = [task({ details: { check: 'rerun', source: 'template' } })];
    expect(netAction({ payload: prompts, plan, signals: evidence })).toEqual({
      missing: [],
      named: { steps: true, address: false },
    });
  });

  it('holds one no task says when it is done', () => {
    const plan = [task({ details: { url: 'https://site.example/pricing', source: 'template' } })];
    expect(netAction({ payload: prompts, plan, signals: evidence }).missing).toEqual(['doneWhen']);
  });

  it('reports every missing part, in order', () => {
    expect(
      netAction({ kind: 'fix_low_scores', payload: {}, plan: [], signals: [] }).missing,
    ).toEqual(NET_ACTION_PARTS);
  });

  /** AC queue 1: a kind whose steps name their targets is held when they don't. */
  it('holds a kind in STEPS_REQUIRED whose working steps name nothing', () => {
    const pages = {
      targetEntity: 'pages',
      targetCount: 1,
      targets: [{ id: 'https://site.example/pricing', label: 'Pricing' }],
    };
    const plan = [
      task({ taskKey: 'fix_canonical', title: null }),
      task({ taskKey: 'validate_technical_fix', title: 'Run Site Audit on /pricing again' }),
    ];
    const action = { kind: 'fix_canonical_tags', payload: pages, plan, signals: evidence };
    expect(netAction(action)).toEqual({
      missing: ['steps'],
      named: { steps: false, address: true },
    });
    // Another kind, not yet required: measured only.
    expect(netAction({ ...action, kind: 'improve_low_ctr_pages' }).missing).toEqual([]);
  });

  it('requires steps only of kinds whose steps name their targets', () => {
    for (const kind of STEPS_REQUIRED) expect(STEPS_NOT_NAMED_YET).not.toContain(kind);
  });

  it("measures, but doesn't hold for, steps that don't name their targets", () => {
    const plan = [
      task({ title: null }),
      task({ taskKey: 'validate_ai_visibility', title: 'Re-run “best crm”' }),
    ];
    expect(netAction({ payload: prompts, plan, signals: evidence })).toEqual({
      missing: [],
      named: { steps: false, address: true },
    });
  });
});
