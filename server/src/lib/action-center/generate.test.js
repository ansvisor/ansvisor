import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// The module reaches the supabase admin client at import time, whose config
// hard-exits when SUPABASE_* env is absent (as in CI).
const from = vi.fn();
vi.mock('../../config/supabase.js', () => ({ default: { from: (...a) => from(...a) } }));
vi.mock('../logger.js', () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));
// A store's topic with a live category page (AC plan P-7): none unless a test says.
const categoryPageFor = vi.hoisted(() => vi.fn());
vi.mock('./category-play.js', () => ({ categoryPageFor: (...a) => categoryPageFor(...a) }));
// How far the brand's data has come (maturity-read.js): a brand long past
// every wait unless a test says.
const MATURE = { runs: 60, days: { search_console: 90, analytics: 90, ai_traffic: 90 } };
const readMaturityFacts = vi.hoisted(() => vi.fn());
vi.mock('./maturity-read.js', () => ({
  readMaturityFacts: (...a) => readMaturityFacts(...a),
}));

import {
  generateActionsForBrand,
  isReplaceable,
  nextSlotKey,
  opensExtraCycle,
  slotDefinition,
} from './generate.js';
import { ENGINE_THRESHOLDS } from '../../config/action-engine.js';

const { maxNewActionsPerDay } = ENGINE_THRESHOLDS.noise;

const BRAND = 'brand-1';
/** A brand with everything connected, so eligibility is not what a test is
 *  measuring unless it says so. */
const ALL_SOURCES = new Set(['tracking', 'competitors', 'site_audits', 'analytics']);
const NOW = new Date('2026-09-16T04:00:00Z');

/**
 * Enough of the PostgREST builder to drive the generator.
 *
 * Each table answers from `tables`, and every write is recorded so a test can
 * assert what the night actually did. The builder is thenable, which is what
 * lets `await supabase.from(x).select(y).eq(...)` resolve without a terminal
 * call.
 */
function mockDb({
  signals = [],
  activeActions = [],
  closedActions = [],
  candidates = [],
  promptVolumes = [],
  failActionUpdates = false,
  brand = null,
  // Someone acted on the stale action before tonight's pass replaced it.
  staleKept = false,
  // Any other table's rows, or `{ error }` for a failed read.
  tables = {},
} = {}) {
  // `log` keeps the order of the writes across tables.
  const writes = { inserted: [], updated: [], upserted: [], log: [] };

  from.mockImplementation((table) => {
    const state = { op: 'select', payload: null, negated: false };

    const builder = {
      select: () => builder,
      eq: () => builder,
      // The generator asks for actions twice: `.not('status', 'in', ...)` for
      // the active ones, `.in('status', [...])` for the closed ones. The mock
      // has to tell them apart or every test sees one list.
      not: () => {
        state.negated = true;
        return builder;
      },
      in: () => builder,
      neq: () => builder,
      gte: () => builder,
      order: () => builder,
      limit: () => builder,
      range: () => builder,
      single: () => Promise.resolve(result()),
      // The brand's Analytics sign-in (resolveBrandSources, 00470): none.
      // The brand's kind of site, for the play: as a test gives it.
      maybeSingle: () => Promise.resolve({ data: table === 'brands' ? brand : null, error: null }),
      insert: (payload) => {
        state.op = 'insert';
        state.payload = payload;
        writes.inserted.push({ table, rows: Array.isArray(payload) ? payload : [payload] });
        return builder;
      },
      update: (payload) => {
        state.op = 'update';
        state.payload = payload;
        writes.updated.push({ table, patch: payload });
        writes.log.push(`update ${table}`);
        return builder;
      },
      upsert: (payload) => {
        state.op = 'upsert';
        writes.upserted.push({ table, rows: Array.isArray(payload) ? payload : [payload] });
        writes.log.push(`upsert ${table}`);
        return builder;
      },
      then: (resolve, reject) => Promise.resolve(result()).then(resolve, reject),
    };

    function result() {
      if (state.op === 'insert') return { data: { id: `new-${table}` }, error: null };
      if (state.op === 'upsert') return { data: null, error: null };
      if (state.op === 'update') {
        if (table === 'actions' && state.payload.dismiss_reason === 'replaced') {
          return { data: staleKept ? [] : [{ id: 'stale' }], error: null };
        }
        const failed =
          failActionUpdates && table === 'actions' && 'priority_score' in state.payload;
        return { data: null, error: failed ? { message: 'column does not exist' } : null };
      }
      if (table === 'signals') return { data: signals, error: null };
      if (table === 'actions') {
        return { data: state.negated ? activeActions : closedActions, error: null };
      }
      if (table === 'action_candidates') return { data: candidates, error: null };
      if (table === 'prompt_volumes') return { data: promptVolumes, error: null };
      if (tables[table]?.error) return { data: null, error: tables[table].error };
      if (tables[table]) return { data: tables[table], error: null };
      return { data: [], error: null };
    }

    return builder;
  });

  return writes;
}

const signal = (over = {}) => ({
  id: 's1',
  kind: 'sharp_drop',
  impact: 'high',
  kpi_keys: ['ai_visibility'],
  // The prompt that fell: a drop names it, so its action can be published
  // (net-action.js).
  payload: { targets: [{ id: 'p-fell', label: 'Best AI rank tracker?' }] },
  // Found three nights ago: a brand-wide drop that has held its nights.
  detected_at: new Date(NOW.getTime() - 2 * 86_400_000).toISOString(),
  previous_value: 40,
  current_value: 20,
  change_value: -20,
  action_id: null,
  ...over,
});

const daysAgo = (n) => new Date(NOW.getTime() - n * 86_400_000).toISOString();

beforeEach(() => {
  from.mockReset();
  categoryPageFor.mockReset().mockResolvedValue(null);
  readMaturityFacts.mockReset().mockResolvedValue(MATURE);
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
});

afterEach(() => {
  vi.useRealTimers();
});

describe('generateActionsForBrand', () => {
  it('opens an action when the kind has no active one', async () => {
    const writes = mockDb({ signals: [signal()] });

    const summary = await generateActionsForBrand(BRAND, { now: NOW });

    expect(summary.created).toBe(1);
    const action = writes.inserted.find((w) => w.table === 'actions');
    expect(action.rows[0]).toMatchObject({
      brand_id: BRAND,
      kind: 'recover_visibility',
      dedup_key: 'recover_visibility',
    });
    // Its own baseline — the "before" half of a future measurement.
    expect(action.rows[0].baseline.signals).toHaveLength(1);
    // Written with its priority (AC-006), from the drop it rests on.
    expect(action.rows[0]).toMatchObject({
      priority_score: expect.any(Number),
      priority_level: expect.stringMatching(/^(critical|high|medium|low)$/),
      priority_reason: expect.objectContaining({ change: 'dropped' }),
      priority_updated_at: NOW.toISOString(),
    });
    // The plan comes from the specification's library, and ends in validation.
    const keys = writes.inserted
      .find((w) => w.table === 'action_tasks')
      .rows.map((r) => r.task_key);
    expect(keys).toContain('validate_ai_visibility');
    expect(keys.at(-1)).toBe('measure_action_outcome');
    // Each with its template's check (AC-010); the analysis none, only what
    // it names (the prompt that fell).
    const rows = writes.inserted.find((w) => w.table === 'action_tasks').rows;
    expect(rows.find((r) => r.task_key === 'validate_ai_visibility').details).toMatchObject({
      check: 'rerun',
      source: 'template',
    });
    const analysis = rows.find((r) => r.task_key.startsWith('analyze_'));
    expect(analysis).toBeDefined();
    expect(analysis.details).not.toHaveProperty('check');
  });

  /**
   * The bug this phase exists for. The nightly pass used to rewrite an active
   * action's payload, so a recovery someone had already started silently
   * became a recovery for a different set of prompts.
   */
  it('never rewrites an active action’s scope', async () => {
    const writes = mockDb({
      signals: [signal({ id: 's2', impact: 'medium' })],
      activeActions: [{ id: 'a1', dedup_key: 'recover_visibility', status: 'in_progress' }],
    });

    const summary = await generateActionsForBrand(BRAND, { now: NOW });

    expect(summary.created).toBe(0);
    expect(summary.refreshed).toBe(1);
    expect(writes.inserted.find((w) => w.table === 'actions')).toBeUndefined();

    const actionPatches = writes.updated.filter((w) => w.table === 'actions');
    for (const patch of actionPatches) {
      expect(patch.patch).not.toHaveProperty('payload');
      expect(patch.patch).not.toHaveProperty('impact');
      expect(patch.patch).not.toHaveProperty('kpi_keys');
    }
  });

  it('links new signals to the active action as evidence', async () => {
    const writes = mockDb({
      signals: [signal({ id: 's3', impact: 'medium' })],
      activeActions: [{ id: 'a1', dedup_key: 'recover_visibility', status: 'new' }],
    });

    await generateActionsForBrand(BRAND, { now: NOW });

    expect(writes.updated.some((w) => w.table === 'signals')).toBe(true);
    expect(
      writes.inserted.some(
        (w) => w.table === 'action_events' && w.rows[0].event === 'signals_linked',
      ),
    ).toBe(true);
  });

  it('keeps every link in action_signals, the signals and the action both ways', async () => {
    const writes = mockDb({ signals: [signal({ id: 's1' }), signal({ id: 's2' })] });

    await generateActionsForBrand(BRAND, { now: NOW });

    const links = writes.upserted.filter((w) => w.table === 'action_signals');
    expect(links.flatMap((w) => w.rows)).toEqual([
      { action_id: 'new-actions', signal_id: 's1', linked_at: NOW.toISOString() },
      { action_id: 'new-actions', signal_id: 's2', linked_at: NOW.toISOString() },
    ]);
  });

  it('writes the link before pointing the signal at the action', async () => {
    const writes = mockDb({ signals: [signal()] });

    await generateActionsForBrand(BRAND, { now: NOW });

    // If the second write fails, the signal is not taken and is linked again
    // the next night, rather than taken with no link to show it by.
    const link = writes.log.indexOf('upsert action_signals');
    const point = writes.log.indexOf('update signals');
    expect(link).toBeGreaterThanOrEqual(0);
    expect(link).toBeLessThan(point);
  });

  /**
   * AC-007: signals stay granular, actions don't multiply. Two prompts that
   * say much the same thing are two signals of one kind, and one kind is one
   * response — so they are one action covering both.
   */
  it('makes one action of two similar prompts with the same root cause', async () => {
    const writes = mockDb({
      signals: [
        signal({
          id: 'best',
          payload: {
            promptText: 'What is the best AI rank tracker?',
            targets: [{ id: 'p-best', label: 'What is the best AI rank tracker?' }],
          },
        }),
        signal({
          id: 'accurate',
          payload: {
            promptText: 'What are the most accurate AI rank tracker tools?',
            targets: [
              { id: 'p-accurate', label: 'What are the most accurate AI rank tracker tools?' },
            ],
          },
        }),
      ],
    });

    const summary = await generateActionsForBrand(BRAND, { now: NOW });

    expect(summary.created).toBe(1);
    expect(writes.inserted.filter((w) => w.table === 'actions')).toHaveLength(1);
    const linked = writes.updated.find((w) => w.table === 'signals');
    expect(linked.patch).toEqual({ action_id: 'new-actions' });
    expect(writes.upserted.flatMap((w) => w.rows).map((row) => row.signal_id)).toEqual([
      'best',
      'accurate',
    ]);
  });

  /**
   * A signal still open after its action closed is a condition still firing.
   * It used to keep pointing at the closed action and never start another.
   */
  it('lets a signal whose action closed start the next cycle', async () => {
    const writes = mockDb({
      signals: [signal({ action_id: 'closed-1' })],
      closedActions: [
        { dedup_key: 'recover_visibility', completed_at: daysAgo(40), updated_at: daysAgo(40) },
      ],
    });

    const summary = await generateActionsForBrand(BRAND, { now: NOW });

    expect(summary.created).toBe(1);
    expect(writes.updated.find((w) => w.table === 'signals').patch).toEqual({
      action_id: 'new-actions',
    });
    // The closed action keeps its link: it still lists the signal.
    expect(writes.upserted.flatMap((w) => w.rows)).toEqual([
      { action_id: 'new-actions', signal_id: 's1', linked_at: NOW.toISOString() },
    ]);
  });

  /**
   * A closed action is the record of one execution cycle. The old code set a
   * completed row's status back to 'new' and cleared completed_at, which
   * destroyed that record instead of adding to it.
   */
  it('never resurrects a closed action', async () => {
    const writes = mockDb({
      signals: [signal()],
      closedActions: [
        { dedup_key: 'recover_visibility', completed_at: daysAgo(40), updated_at: daysAgo(40) },
      ],
    });

    await generateActionsForBrand(BRAND, { now: NOW });

    const patches = writes.updated.filter((w) => w.table === 'actions');
    for (const patch of patches) {
      expect(patch.patch).not.toHaveProperty('status');
      expect(patch.patch).not.toHaveProperty('completed_at');
    }
    expect(
      writes.inserted.some((w) => w.table === 'action_events' && w.rows[0].event === 'reopened'),
    ).toBe(false);
  });

  it('opens a new cycle once the rest window has passed', async () => {
    const writes = mockDb({
      signals: [signal()],
      // No active action; the last cycle closed well outside the rest window.
      closedActions: [
        { dedup_key: 'recover_visibility', completed_at: daysAgo(40), updated_at: daysAgo(40) },
      ],
    });

    const summary = await generateActionsForBrand(BRAND, { now: NOW });

    expect(summary.created).toBe(1);
    expect(summary.resting).toBe(0);
    // A second row beside the old one, not a rewrite of it.
    expect(writes.inserted.find((w) => w.table === 'actions')).toBeDefined();
    expect(writes.updated.filter((w) => w.table === 'actions')).toHaveLength(0);
  });

  it('rests instead of reopening the night after a cycle closed', async () => {
    const writes = mockDb({
      signals: [signal()],
      closedActions: [
        { dedup_key: 'recover_visibility', completed_at: daysAgo(1), updated_at: daysAgo(1) },
      ],
    });

    const summary = await generateActionsForBrand(BRAND, { now: NOW });

    expect(summary.created).toBe(0);
    expect(summary.resting).toBe(1);
    expect(writes.inserted.find((w) => w.table === 'actions')).toBeUndefined();
  });

  it('does not rest after the pass closed one itself because its signals resolved', async () => {
    const byPass = {
      dedup_key: 'recover_visibility',
      dismiss_reason: 'signals_resolved',
      completed_at: null,
      updated_at: daysAgo(1),
    };
    mockDb({ signals: [signal({ action_id: 'closed-1' })], closedActions: [byPass] });
    expect(await generateActionsForBrand(BRAND, { now: NOW })).toMatchObject({
      created: 1,
      resting: 0,
    });

    // A person's dismissal within the window still rests the kind.
    mockDb({
      signals: [signal()],
      closedActions: [
        byPass,
        {
          dedup_key: 'recover_visibility',
          dismiss_reason: 'not_now',
          completed_at: null,
          updated_at: daysAgo(5),
        },
      ],
    });
    expect(await generateActionsForBrand(BRAND, { now: NOW })).toMatchObject({
      created: 0,
      resting: 1,
    });
  });

  it('does nothing for a kind with no matching open signals', async () => {
    const writes = mockDb({ signals: [] });

    const summary = await generateActionsForBrand(BRAND, { now: NOW });

    expect(summary).toEqual({
      created: 0,
      replaced: 0,
      rescored: 0,
      refreshed: 0,
      resting: 0,
      ineligible: 0,
      watching: 0,
      held: 0,
      capped: 0,
      queued: 0,
      waiting: 0,
      stale: 0,
      maturity: {
        runs: { have: 60, need: 7 },
        days: {
          search_console: { have: 90, need: 28 },
          analytics: { have: 90, need: 28 },
          ai_traffic: { have: 90, need: 28 },
        },
        watching: [],
      },
    });
    expect(writes.inserted).toHaveLength(0);
  });
});

/**
 * Phase 4 (#818): the engine stopped knowing any definition by name. What is
 * tested here is the part it still owns — whether a brand may have this
 * definition at all, and how many it may have in one day.
 */
describe('a stale action', () => {
  const stale = (over = {}) => ({
    id: 'a1',
    dedup_key: 'recover_visibility',
    status: 'new',
    created_at: daysAgo(45),
    stale_at: daysAgo(10),
    baseline: { signals: [{ id: 's1' }] },
    ...over,
  });
  const events = (writes) =>
    writes.inserted
      .filter((w) => w.table === 'action_events')
      .map((w) => [w.rows[0].action_id, w.rows[0].event, w.rows[0].data]);

  it('is replaced by a new action of its kind, its still-open signals included', async () => {
    const writes = mockDb({
      signals: [signal({ id: 's1', action_id: 'a1' }), signal({ id: 's2' })],
      activeActions: [stale()],
    });

    const summary = await generateActionsForBrand(BRAND, { now: NOW });

    expect(summary).toMatchObject({ created: 1, replaced: 1, refreshed: 0 });
    const retired = writes.updated.find(
      (w) => w.table === 'actions' && w.patch.dismiss_reason === 'replaced',
    );
    expect(retired.patch).toMatchObject({ status: 'dismissed', completed_at: null });
    const opened = writes.inserted.find((w) => w.table === 'actions');
    expect(opened).toBeDefined();
    // Both signals: the old scope and the newcomer.
    const links = writes.upserted.filter((w) => w.table === 'action_signals');
    expect(links.flatMap((w) => w.rows.map((r) => r.signal_id)).sort()).toEqual(['s1', 's2']);
    expect(events(writes)).toEqual(
      expect.arrayContaining([
        ['a1', 'replaced', { by: 'new-actions' }],
        ['new-actions', 'replaces', { action: 'a1' }],
      ]),
    );
    // Its evidence went to the new action, not onto the old one.
    expect(events(writes).some(([id, event]) => id === 'a1' && event === 'signals_linked')).toBe(
      false,
    );
  });

  it('closes before the new one opens: one active action per kind', async () => {
    const writes = mockDb({ signals: [signal({ id: 's2' })], activeActions: [stale()] });

    await generateActionsForBrand(BRAND, { now: NOW });

    const retiredAt = writes.log.indexOf('update actions');
    const linkedAt = writes.log.indexOf('upsert action_signals');
    expect(retiredAt).toBeGreaterThanOrEqual(0);
    expect(retiredAt).toBeLessThan(linkedAt);
  });

  it('is replaced even when the kind closed a cycle recently: nobody closed this one', async () => {
    mockDb({
      signals: [signal({ id: 's2' })],
      activeActions: [stale()],
      closedActions: [
        { dedup_key: 'recover_visibility', completed_at: daysAgo(3), updated_at: daysAgo(3) },
      ],
    });

    const summary = await generateActionsForBrand(BRAND, { now: NOW });

    expect(summary).toMatchObject({ created: 1, replaced: 1, resting: 0 });
  });

  it('is kept when someone is working on it', async () => {
    const writes = mockDb({
      signals: [signal({ id: 's2', impact: 'medium' })],
      activeActions: [stale({ status: 'in_progress' })],
    });

    const summary = await generateActionsForBrand(BRAND, { now: NOW });

    expect(summary).toMatchObject({ created: 0, replaced: 0, refreshed: 1 });
    expect(writes.inserted.find((w) => w.table === 'actions')).toBeUndefined();
  });

  it('is kept when it is not stale', async () => {
    const writes = mockDb({
      signals: [signal({ id: 's2', impact: 'medium' })],
      activeActions: [stale({ stale_at: null })],
    });

    const summary = await generateActionsForBrand(BRAND, { now: NOW });

    expect(summary).toMatchObject({ created: 0, replaced: 0, refreshed: 1 });
    expect(writes.updated.some((w) => w.patch.dismiss_reason === 'replaced')).toBe(false);
  });

  it('opens nothing when someone acted on it before the pass closed it', async () => {
    const writes = mockDb({
      signals: [signal({ id: 's2' })],
      activeActions: [stale()],
      staleKept: true,
    });

    const summary = await generateActionsForBrand(BRAND, { now: NOW });

    expect(summary).toMatchObject({ created: 0, replaced: 0 });
    expect(writes.inserted.find((w) => w.table === 'actions')).toBeUndefined();
  });
});

describe('isReplaceable', () => {
  it('takes a stale action still New, and nothing else', () => {
    expect(isReplaceable({ status: 'new', stale_at: daysAgo(1) })).toBe(true);
    expect(isReplaceable({ status: 'new', stale_at: null })).toBe(false);
    expect(isReplaceable({ status: 'on_hold', stale_at: daysAgo(1) })).toBe(false);
  });
});

describe('eligibility', () => {
  // A page opportunity names its landing page (signals/record.js).
  const opportunity = () =>
    signal({ kind: 'page_opportunity', impact: 'medium', payload: { landingPage: '/pricing' } });

  it('does not raise a definition the brand has no data for', async () => {
    const writes = mockDb({ signals: [opportunity()] });

    // Page opportunities are landing pages read from an analytics connection.
    const summary = await generateActionsForBrand(BRAND, {
      now: NOW,
      sources: new Set(['tracking']),
    });

    expect(summary.created).toBe(0);
    expect(summary.ineligible).toBe(1);
    expect(writes.inserted.find((w) => w.table === 'actions')).toBeUndefined();
  });

  it('raises it once the source is connected', async () => {
    const writes = mockDb({ signals: [opportunity()] });

    const summary = await generateActionsForBrand(BRAND, { now: NOW, sources: ALL_SOURCES });

    expect(summary.created).toBe(1);
    expect(summary.ineligible).toBe(0);
    expect(writes.inserted.find((w) => w.table === 'actions').rows[0]).toMatchObject({
      kind: 'capture_ai_traffic',
      category: 'growth',
    });
  });

  /**
   * Losing a source mid-cycle must not orphan work already handed out: the
   * action stays, and evidence keeps attaching to it.
   */
  it('keeps maintaining an active action whose source went away', async () => {
    const writes = mockDb({
      signals: [signal({ id: 's9', kind: 'page_opportunity', impact: 'medium' })],
      activeActions: [{ id: 'a9', dedup_key: 'capture_ai_traffic', status: 'in_progress' }],
    });

    const summary = await generateActionsForBrand(BRAND, {
      now: NOW,
      sources: new Set(['tracking']),
    });

    expect(summary.refreshed).toBe(1);
    expect(summary.ineligible).toBe(0);
    expect(writes.updated.some((w) => w.table === 'signals')).toBe(true);
  });
});

describe('the daily cap', () => {
  /** One open signal for every definition that exists. */
  const oneOfEachKind = () =>
    [
      'sharp_drop',
      'visibility_slipping',
      'platform_gap',
      'uncited_mentions',
      'page_opportunity',
      'audit_low_score',
      'competitor_citation_gap',
      'competitor_surge',
    ].map((kind, index) =>
      signal({
        id: `s${index}`,
        kind,
        impact: 'medium',
        // Site Audit's low scores name pages by address, as record.js stores them.
        ...(kind === 'audit_low_score'
          ? { payload: { urls: [{ url: 'https://site.example/slow', score: 0.3 }] } }
          : {}),
      }),
    );

  it('stops at the configured number of new actions a day', async () => {
    const writes = mockDb({ signals: oneOfEachKind() });

    const summary = await generateActionsForBrand(BRAND, { now: NOW, sources: ALL_SOURCES });

    expect(summary.created).toBe(maxNewActionsPerDay);
    expect(summary.capped).toBe(8 - maxNewActionsPerDay);
    expect(writes.inserted.filter((w) => w.table === 'actions')).toHaveLength(maxNewActionsPerDay);
  });

  /**
   * The budget is the day's, not the run's. An action raised this morning
   * and dismissed by lunch still spent its slot — the brand was told.
   */
  it('counts what the brand was already given today', async () => {
    const spent = Array.from({ length: maxNewActionsPerDay - 1 }, (_, i) => ({
      id: `spent-${i}`,
      dedup_key: `unrelated-${i}`,
      status: 'new',
      created_at: NOW.toISOString(),
    }));
    const writes = mockDb({ signals: oneOfEachKind(), activeActions: spent });

    const summary = await generateActionsForBrand(BRAND, { now: NOW, sources: ALL_SOURCES });

    expect(summary.created).toBe(1);
    expect(writes.inserted.filter((w) => w.table === 'actions')).toHaveLength(1);
  });

  /** A finding sent from Chat is a person's send, as Improve's or Content's: it counts. */
  it('counts actions sent from Chat today, as any a person sent', async () => {
    const fromChat = Array.from({ length: maxNewActionsPerDay - 1 }, (_, i) => ({
      id: `chat-${i}`,
      dedup_key: `chat_finding:fix:${i}`,
      kind: 'chat_finding',
      status: 'new',
      created_at: NOW.toISOString(),
    }));
    mockDb({ signals: oneOfEachKind(), activeActions: fromChat });

    const summary = await generateActionsForBrand(BRAND, { now: NOW, sources: ALL_SOURCES });

    expect(summary.created).toBe(1);
  });

  it('ignores actions raised on earlier days', async () => {
    const yesterday = Array.from({ length: maxNewActionsPerDay }, (_, i) => ({
      id: `old-${i}`,
      dedup_key: `unrelated-${i}`,
      status: 'new',
      created_at: daysAgo(1),
    }));
    mockDb({ signals: oneOfEachKind(), activeActions: yesterday });

    const summary = await generateActionsForBrand(BRAND, { now: NOW, sources: ALL_SOURCES });

    expect(summary.created).toBe(maxNewActionsPerDay);
  });

  /** When there is room for one, it goes to the one that matters most. */
  it('spends the last slot on the highest impact candidate', async () => {
    const spent = Array.from({ length: maxNewActionsPerDay - 1 }, (_, i) => ({
      id: `spent-${i}`,
      dedup_key: `unrelated-${i}`,
      status: 'new',
      created_at: NOW.toISOString(),
    }));
    const writes = mockDb({
      signals: [
        signal({ id: 'low', kind: 'platform_gap', impact: 'low' }),
        signal({ id: 'high', kind: 'sharp_drop', impact: 'high' }),
      ],
      activeActions: spent,
    });

    const summary = await generateActionsForBrand(BRAND, { now: NOW, sources: ALL_SOURCES });

    expect(summary.created).toBe(1);
    expect(summary.capped).toBe(1);
    expect(writes.inserted.find((w) => w.table === 'actions').rows[0].kind).toBe(
      'recover_visibility',
    );
  });
});

describe('the definition version', () => {
  it('is stamped on the action that the definition raised', async () => {
    const writes = mockDb({ signals: [signal()] });

    await generateActionsForBrand(BRAND, { now: NOW, sources: ALL_SOURCES });

    const row = writes.inserted.find((w) => w.table === 'actions').rows[0];
    expect(row.definition_version).toBeGreaterThanOrEqual(1);
    expect(Number.isInteger(row.definition_version)).toBe(true);
  });
});

/**
 * Phase 5's exit condition (#818), through the writer rather than the
 * planner: two brands with the same problem, one with an integration
 * connected and one without, are given different work.
 */
describe('the task plan the action is created with', () => {
  const taskRows = (writes) =>
    (writes.inserted.find((w) => w.table === 'action_tasks')?.rows ?? []).map(
      (row) => row.task_key,
    );

  /** Task Library acceptance tests 1 and 2: G17 without Search Console gets
   *  no Search Console task; with it, the planner may include one. */
  const underperforming = () =>
    signal({
      kind: 'content_underperforming',
      impact: 'medium',
      payload: { targets: [{ id: 'https://brand.example/guide', label: 'The guide' }] },
    });

  it('plans a Search Console task for a brand that has Search Console', async () => {
    const writes = mockDb({ signals: [underperforming()] });

    await generateActionsForBrand(BRAND, {
      now: NOW,
      sources: new Set(['tracking', 'search_console']),
    });

    expect(taskRows(writes)).toContain('analyze_gsc_demand');
  });

  it('plans none for a brand that does not', async () => {
    const writes = mockDb({ signals: [underperforming()] });

    await generateActionsForBrand(BRAND, { now: NOW, sources: new Set(['tracking']) });

    expect(taskRows(writes)).not.toContain('analyze_gsc_demand');
    expect(taskRows(writes)).toContain('optimize_content');
  });

  /** Task Library acceptance tests 3 and 4: an existing page is optimised; a
   *  missing one is briefed and drafted — never both. */
  const promptTargets = (mapped) =>
    signal({
      kind: 'prompt_visibility_gap',
      impact: 'medium',
      payload: { targets: [{ id: 'p1', label: 'a prompt', mapped }] },
    });

  it('optimises the page that exists', async () => {
    const writes = mockDb({ signals: [promptTargets(true)] });

    await generateActionsForBrand(BRAND, { now: NOW, sources: ALL_SOURCES });

    expect(taskRows(writes)).toContain('optimize_content');
    expect(taskRows(writes)).not.toContain('create_content_draft');
  });

  it('briefs and drafts the page that does not', async () => {
    const writes = mockDb({ signals: [promptTargets(false)] });

    await generateActionsForBrand(BRAND, { now: NOW, sources: ALL_SOURCES });

    expect(taskRows(writes)).toEqual(
      expect.arrayContaining(['create_content_brief', 'create_content_draft']),
    );
    expect(taskRows(writes)).not.toContain('optimize_content');
  });

  it('opens the action with the prompts its work is about (AC plan P-3)', async () => {
    const prompt = '11111111-1111-4111-8111-111111111111';
    const writes = mockDb({
      signals: [
        signal({
          kind: 'prompt_visibility_gap',
          impact: 'medium',
          payload: { targets: [{ id: prompt, label: 'a prompt', mapped: false }] },
        }),
      ],
    });

    await generateActionsForBrand(BRAND, { now: NOW, sources: ALL_SOURCES });

    const action = writes.inserted.find((w) => w.table === 'actions').rows[0];
    expect(action.payload.promptIds).toEqual([prompt]);
    // No page is mapped to it in this brand: none is named.
    expect(action.payload).not.toHaveProperty('pages');
  });

  it('opens G15 with the play its prompts pick (AC plan P-2)', async () => {
    const a = '11111111-1111-4111-8111-111111111111';
    const b = '22222222-2222-4222-8222-222222222222';
    const writes = mockDb({
      signals: [
        signal({
          kind: 'uncovered_demand',
          impact: 'high',
          payload: {
            targets: [
              { id: a, label: 'crm vs hubspot' },
              { id: b, label: 'how to' },
            ],
          },
        }),
      ],
      promptVolumes: [
        { prompt_id: a, est_ai_volume: 900, intent: 'vs-review', fetched_at: NOW.toISOString() },
        { prompt_id: b, est_ai_volume: 100, intent: 'how-to', fetched_at: NOW.toISOString() },
      ],
    });

    await generateActionsForBrand(BRAND, {
      now: NOW,
      sources: new Set([...ALL_SOURCES, 'volumes']),
    });

    const action = writes.inserted.find((w) => w.table === 'actions').rows[0];
    expect(action.kind).toBe('create_content_for_demand');
    // No site type set and nothing pointing elsewhere: read as B2B.
    expect(action.payload.play).toMatchObject({
      id: 'comparison',
      assetType: 'comparison',
      siteType: 'b2b',
      reasons: [{ kind: 'intent', prompts: 1, of: 2, share: 0.9 }],
      supporting: [],
    });
  });

  describe('a store’s topic action (G16, AC plan P-7)', () => {
    const TOPIC = '33333333-3333-4333-8333-333333333333';
    const topicSignal = () =>
      signal({
        kind: 'topic_uncovered',
        impact: 'medium',
        payload: { targets: [{ id: TOPIC, label: 'Cold brew' }], topicName: 'Cold brew' },
      });

    it('optimizes the topic’s live category page, its best sellers locked in', async () => {
      categoryPageFor.mockResolvedValue({
        category: {
          id: 'c1',
          name: 'Coffee > Cold Brew',
          url: 'https://shop.example/collections/cold-brew',
          inStock: 12,
        },
        products: ['p1', 'p2'],
      });
      const writes = mockDb({ signals: [topicSignal()], brand: { site_type: 'ecommerce' } });

      await generateActionsForBrand(BRAND, {
        now: NOW,
        sources: new Set([...ALL_SOURCES, 'topics']),
      });

      expect(categoryPageFor).toHaveBeenCalledWith(BRAND, [TOPIC]);
      const action = writes.inserted.find((w) => w.table === 'actions').rows[0];
      expect(action.kind).toBe('create_content_for_topics');
      expect(action.definition_version).toBe(2);
      expect(action.payload).toMatchObject({
        contentExists: true,
        pages: ['https://shop.example/collections/cold-brew'],
        products: ['p1', 'p2'],
        play: {
          id: 'category_page',
          assetType: 'category_page',
          siteType: 'ecommerce',
          reasons: [
            {
              kind: 'category',
              category: 'Coffee > Cold Brew',
              page: 'https://shop.example/collections/cold-brew',
              inStock: 12,
            },
          ],
        },
      });
      expect(taskRows(writes)).toContain('optimize_content');
      expect(taskRows(writes)).not.toContain('create_content_brief');
    });

    describe('a buying guide next to the live category page', () => {
      const PAGE = 'https://shop.example/collections/cold-brew';
      const found = (guideMissing) => ({
        category: { id: 'c1', name: 'Coffee > Cold Brew', url: PAGE, inStock: 12 },
        products: ['p1', 'p2'],
        guideMissing,
      });
      const run = (over = {}) => {
        const writes = mockDb({
          signals: [topicSignal()],
          brand: { site_type: 'ecommerce' },
          ...over,
        });
        return generateActionsForBrand(BRAND, {
          now: NOW,
          sources: new Set([...ALL_SOURCES, 'topics']),
        }).then((summary) => ({ summary, writes }));
      };
      const opened = (writes) => writes.inserted.find((w) => w.table === 'actions')?.rows[0];

      it('is suggested when the topic has no guide yet, linking the page', async () => {
        categoryPageFor.mockResolvedValue(found(true));
        const { writes } = await run();
        const action = opened(writes);
        // The page is still optimized: its play, pages and plan as before.
        expect(action.payload).toMatchObject({
          contentExists: true,
          pages: [PAGE],
          products: ['p1', 'p2'],
          play: { id: 'category_page', reasons: [{ kind: 'category', page: PAGE }] },
        });
        expect(action.payload.play.supporting).toEqual([
          {
            id: 'buying_guide',
            assetType: 'buying_guide',
            kind: 'category',
            category: 'Coffee > Cold Brew',
            linkTo: PAGE,
          },
        ]);
        expect(taskRows(writes)).toContain('optimize_content');
      });

      it('is not when the topic has a guide, written or published', async () => {
        categoryPageFor.mockResolvedValue(found(false));
        const { writes } = await run();
        expect(opened(writes).payload.play).toMatchObject({ id: 'category_page', supporting: [] });
      });

      it('comes only with an action the night opens: never beside an active one, nor while resting', async () => {
        categoryPageFor.mockResolvedValue(found(true));
        // The topic action is open already: its scope stays, nothing is suggested again.
        const active = await run({
          activeActions: [
            {
              id: 'a1',
              dedup_key: 'create_content_for_topics',
              status: 'in_progress',
              kind: 'create_content_for_topics',
              payload: {},
            },
          ],
        });
        expect(active.summary.created).toBe(0);
        expect(opened(active.writes)).toBeUndefined();
        // Its last cycle closed yesterday: it rests.
        const resting = await run({
          closedActions: [
            {
              dedup_key: 'create_content_for_topics',
              completed_at: daysAgo(1),
              updated_at: daysAgo(1),
            },
          ],
        });
        expect(resting.summary.resting).toBe(1);
        expect(opened(resting.writes)).toBeUndefined();
        expect(categoryPageFor).not.toHaveBeenCalled();
      });
    });

    it('writes a buying guide when the topic’s category has products but no page (EC-1)', async () => {
      categoryPageFor.mockResolvedValue({
        category: { id: 'c2', name: 'Gifts', url: null, inStock: 4 },
        products: ['p3'],
      });
      const writes = mockDb({ signals: [topicSignal()], brand: { site_type: 'ecommerce' } });
      await generateActionsForBrand(BRAND, {
        now: NOW,
        sources: new Set([...ALL_SOURCES, 'topics']),
      });
      const action = writes.inserted.find((w) => w.table === 'actions').rows[0];
      expect(action.payload).toMatchObject({
        contentExists: false,
        products: ['p3'],
        play: { id: 'buying_guide', assetType: 'buying_guide' },
      });
      expect(action.payload).not.toHaveProperty('pages');
      expect(taskRows(writes)).toEqual(
        expect.arrayContaining(['create_content_brief', 'create_content_draft']),
      );
    });

    it('writes a new page off a store, or without a category page', async () => {
      const writes = mockDb({ signals: [topicSignal()], brand: { site_type: 'ecommerce' } });
      await generateActionsForBrand(BRAND, {
        now: NOW,
        sources: new Set([...ALL_SOURCES, 'topics']),
      });
      expect(taskRows(writes)).toEqual(
        expect.arrayContaining(['create_content_brief', 'create_content_draft']),
      );
      expect(taskRows(writes)).not.toContain('optimize_content');
      expect(writes.inserted.find((w) => w.table === 'actions').rows[0].payload.contentExists).toBe(
        false,
      );

      categoryPageFor.mockClear();
      mockDb({ signals: [topicSignal()], brand: { site_type: 'b2b' } });
      await generateActionsForBrand(BRAND, {
        now: NOW,
        sources: new Set([...ALL_SOURCES, 'topics']),
      });
      expect(categoryPageFor).not.toHaveBeenCalled();
    });

    /** Its prompts by name, a new page's address and the proof a store needs (AC maturity PR 2). */
    const PROMPTS = [
      {
        id: '44444444-4444-4444-8444-444444444441',
        text: 'how to make cold brew',
        is_active: true,
      },
      { id: '44444444-4444-4444-8444-444444444442', text: 'cold brew ratio', is_active: true },
    ];
    const task = (writes, key) =>
      writes.inserted
        .find((w) => w.table === 'action_tasks')
        .rows.find((row) => row.task_key === key);

    it("names its prompts and the new page's address in its tasks", async () => {
      const writes = mockDb({
        signals: [topicSignal()],
        brand: { site_type: 'ecommerce' },
        tables: {
          prompts: PROMPTS,
          site_pages: [{ url: 'https://shop.example/journal/espresso-guide', title: 'Espresso' }],
        },
      });
      await generateActionsForBrand(BRAND, {
        now: NOW,
        sources: new Set([...ALL_SOURCES, 'topics']),
      });
      const brief = task(writes, 'create_content_brief');
      expect(brief.details.where).toBe('New page · suggested address /guides/cold-brew');
      expect(brief.details.how).toContain(
        'Make each prompt a heading: “how to make cold brew” and “cold brew ratio”',
      );
      expect(task(writes, 'create_content_draft').details.how).toContain(
        'Show the products that fit each prompt, with price and the feature that decides it',
      );
    });

    it('plans its tasks as before when they cannot be read', async () => {
      const { logger } = await import('../logger.js');
      logger.warn.mockClear();
      const writes = mockDb({
        signals: [topicSignal()],
        brand: { site_type: 'ecommerce' },
        tables: { prompts: PROMPTS, site_pages: { error: { message: 'timeout' } } },
      });
      await generateActionsForBrand(BRAND, {
        now: NOW,
        sources: new Set([...ALL_SOURCES, 'topics']),
      });
      expect(taskRows(writes)).toContain('create_content_brief');
      expect(task(writes, 'create_content_brief').details.where).not.toContain('suggested address');
      expect(logger.warn).toHaveBeenCalledWith(
        expect.objectContaining({ err: 'site_pages read: timeout' }),
        "[actions] tasks' prompts and pages not read",
      );
    });
  });

  it('opens other kinds without a play', async () => {
    const writes = mockDb({ signals: [promptTargets(false)] });

    await generateActionsForBrand(BRAND, { now: NOW, sources: ALL_SOURCES });

    const action = writes.inserted.find((w) => w.table === 'actions').rows[0];
    expect(action.payload).not.toHaveProperty('play');
  });

  /** Task Library acceptance test 5: no publishing integration does not block
   *  the action — a person publishes. */
  it('gives publishing to a person when no publishing tool exists', async () => {
    const writes = mockDb({ signals: [promptTargets(false)] });

    await generateActionsForBrand(BRAND, { now: NOW, sources: ALL_SOURCES });

    const publish = writes.inserted
      .find((w) => w.table === 'action_tasks')
      .rows.find((row) => row.task_key === 'publish_content');
    expect(publish).toMatchObject({ mode: 'human', permission: 'execute' });
  });

  it('records how each task may be carried out, and what it waits on', async () => {
    const writes = mockDb({ signals: [signal()] });

    await generateActionsForBrand(BRAND, { now: NOW, sources: ALL_SOURCES });

    const rows = writes.inserted.find((w) => w.table === 'action_tasks').rows;
    for (const row of rows) {
      expect(['system', 'agent', 'human', 'human_or_agent']).toContain(row.mode);
      expect(['read', 'write', 'execute']).toContain(row.permission);
      expect(Array.isArray(row.depends_on)).toBe(true);
      expect(row.task_version).toBeGreaterThanOrEqual(1);
    }
    // Positions are contiguous whatever the plan dropped.
    expect(rows.map((row) => row.position)).toEqual(rows.map((_, i) => i + 1));
  });

  it('names the target on a task whose payload resolves one', async () => {
    const writes = mockDb({
      signals: [
        signal({
          kind: 'platform_gap',
          impact: 'medium',
          payload: { platform: 'gemini-web', bestPlatform: 'chatgpt-web' },
        }),
      ],
    });

    await generateActionsForBrand(BRAND, { now: NOW, sources: ALL_SOURCES });

    // "Compare how gemini-web answers…" — the task names what it acts on as a
    // count and an entity, rendered by the web in the reader's language.
    const compare = writes.inserted
      .find((w) => w.table === 'action_tasks')
      .rows.find((row) => row.task_key === 'analyze_platform_gap');
    expect(compare.title_params).toEqual({ count: 1, entity: 'platforms' });
  });

  it("writes a task's title and spec in the brand's language", async () => {
    const platformGap = signal({
      kind: 'platform_gap',
      impact: 'medium',
      payload: { platform: 'gemini-web', bestPlatform: 'chatgpt-web' },
    });
    const titleOf = (writes) =>
      writes.inserted
        .find((w) => w.table === 'action_tasks')
        .rows.find((row) => row.task_key === 'analyze_platform_gap').title;

    const turkish = mockDb({ signals: [platformGap], brand: { language: 'tr' } });
    await generateActionsForBrand(BRAND, { now: NOW, sources: ALL_SOURCES });
    expect(titleOf(turkish)).toBe('Gemini yanıtlarının nerede adınızı anmayı bıraktığını görün');

    const english = mockDb({ signals: [platformGap] });
    await generateActionsForBrand(BRAND, { now: NOW, sources: ALL_SOURCES });
    expect(titleOf(english)).toBe('See where Gemini stopped naming you');
  });
});

/**
 * Phase 6's exit condition (#818): a finding the engine cannot act on yet is
 * not lost. One active action per definition is the right rule, but until now
 * it left a second finding nowhere to go — linked as evidence and then
 * forgotten, because the next cycle was built from whatever happened to be
 * open on the night the slot freed up.
 */
/**
 * Data maturity (maturity.js, AC maturity plan PR 4): a kind waits for its
 * evidence before it is published, and is watched until then.
 */
describe('data maturity', () => {
  const platformGap = () =>
    signal({
      id: 'gemini',
      kind: 'platform_gap',
      impact: 'medium',
      payload: {
        targets: [{ id: 'gemini-web', label: 'gemini-web' }],
        platform: 'gemini-web',
        bestPlatform: 'chatgpt-web',
      },
    });

  it('watches an AI-answer finding until the brand has had its 7 runs', async () => {
    readMaturityFacts.mockResolvedValue({ runs: 3, days: {} });
    const writes = mockDb({ signals: [platformGap()] });

    const summary = await generateActionsForBrand(BRAND, { now: NOW, sources: ALL_SOURCES });

    expect(summary).toMatchObject({ created: 0, watching: 1, queued: 1, waiting: 1 });
    expect(writes.inserted.find((w) => w.table === 'actions')).toBeUndefined();
    expect(writes.updated.find((w) => w.table === 'signals')).toBeUndefined();
    // Kept with the night's record, for Today's data status.
    expect(summary.maturity).toEqual({
      runs: { have: 3, need: 7 },
      days: {},
      watching: [
        {
          kind: 'expand_platform_visibility',
          signals: 1,
          wait: { unit: 'runs', have: 3, need: 7 },
        },
      ],
    });
  });

  it('publishes it on the 7th run', async () => {
    readMaturityFacts.mockResolvedValue({ runs: 7, days: {} });
    mockDb({ signals: [platformGap()] });

    const summary = await generateActionsForBrand(BRAND, { now: NOW, sources: ALL_SOURCES });

    expect(summary).toMatchObject({ created: 1, watching: 0 });
  });

  it('publishes a Site Audit finding on day 0', async () => {
    readMaturityFacts.mockResolvedValue({ runs: 1, days: {} });
    mockDb({
      signals: [
        signal({
          kind: 'canonical_issue',
          impact: 'medium',
          payload: { targets: [{ id: 'https://brand.example/guide', label: 'The guide' }] },
        }),
      ],
    });

    const summary = await generateActionsForBrand(BRAND, { now: NOW, sources: ALL_SOURCES });

    expect(summary).toMatchObject({ created: 1, watching: 0 });
  });

  it('opens a brand-wide drop once it has held 3 nights, and watches it before', async () => {
    readMaturityFacts.mockResolvedValue({ runs: 60, days: {} });
    mockDb({
      signals: [signal({ detected_at: new Date(NOW.getTime() - 86_400_000).toISOString() })],
    });

    const second = await generateActionsForBrand(BRAND, { now: NOW, sources: ALL_SOURCES });

    expect(second).toMatchObject({ created: 0, watching: 1 });
    expect(second.maturity.watching[0]).toMatchObject({
      kind: 'recover_visibility',
      wait: { unit: 'nights', have: 2, need: 3 },
    });

    mockDb({ signals: [signal()] });
    const third = await generateActionsForBrand(BRAND, { now: NOW, sources: ALL_SOURCES });
    expect(third).toMatchObject({ created: 1, watching: 0 });
  });

  it('publishes as before when the maturity read fails', async () => {
    readMaturityFacts.mockRejectedValue(new Error('timeout'));
    mockDb({ signals: [platformGap()] });

    const summary = await generateActionsForBrand(BRAND, { now: NOW, sources: ALL_SOURCES });

    expect(summary).toMatchObject({ created: 1, watching: 0 });
    expect(summary).not.toHaveProperty('maturity');
  });
});

/**
 * The net action rule (net-action.js, AC maturity plan PR 3): an action that
 * can't name its targets, a place, a done-when or its evidence isn't
 * published. Its finding stays a signal.
 */
describe('the net action rule', () => {
  /** A brand-wide drop with no prompt that fell enough to name. */
  const namesNothing = () => signal({ id: 'vague', payload: {} });

  it('holds an action that names no target: its finding stays a signal', async () => {
    const writes = mockDb({ signals: [namesNothing()] });

    const summary = await generateActionsForBrand(BRAND, { now: NOW, sources: ALL_SOURCES });

    expect(summary).toMatchObject({ created: 0, held: 1, capped: 0, queued: 1, waiting: 1 });
    expect(writes.inserted.find((w) => w.table === 'actions')).toBeUndefined();
    expect(writes.inserted.find((w) => w.table === 'action_tasks')).toBeUndefined();
    // Its signal stays open, linked to nothing; its candidate keeps waiting.
    expect(writes.updated.find((w) => w.table === 'signals')).toBeUndefined();
    expect(writes.upserted.find((w) => w.table === 'action_signals')).toBeUndefined();
    expect(
      writes.updated.some((w) => w.table === 'action_candidates' && w.patch.status === 'promoted'),
    ).toBe(false);
    expect(writes.inserted.find((w) => w.table === 'action_candidates').rows[0]).toMatchObject({
      definition_id: 'recover_visibility',
      status: 'waiting',
      signal_ids: ['vague'],
    });
  });

  it("gives a held action's slot to the next in line", async () => {
    const spent = Array.from({ length: maxNewActionsPerDay - 1 }, (_, i) => ({
      id: `spent-${i}`,
      dedup_key: `unrelated-${i}`,
      status: 'new',
      created_at: NOW.toISOString(),
    }));
    const writes = mockDb({
      signals: [
        namesNothing(),
        signal({
          id: 'gemini',
          kind: 'platform_gap',
          impact: 'low',
          payload: {
            targets: [{ id: 'gemini-web', label: 'gemini-web' }],
            platform: 'gemini-web',
            bestPlatform: 'chatgpt-web',
          },
        }),
      ],
      activeActions: spent,
    });

    const summary = await generateActionsForBrand(BRAND, { now: NOW, sources: ALL_SOURCES });

    expect(summary).toMatchObject({ created: 1, held: 1, capped: 0 });
    const actions = writes.inserted.filter((w) => w.table === 'actions');
    expect(actions).toHaveLength(1);
    expect(actions[0].rows[0].kind).toBe('expand_platform_visibility');
  });

  it("keeps on the created event whether its steps name their targets, to measure each kind's gap", async () => {
    const writes = mockDb({ signals: [signal()] });

    await generateActionsForBrand(BRAND, { now: NOW, sources: ALL_SOURCES });

    const created = writes.inserted.find(
      (w) => w.table === 'action_events' && w.rows[0].event === 'created',
    );
    expect(created.rows[0].data.named).toEqual({
      steps: expect.any(Boolean),
      address: expect.any(Boolean),
    });
  });
});

describe('the candidate queue', () => {
  const queueWrites = (writes) => [
    ...writes.inserted.filter((w) => w.table === 'action_candidates'),
    ...writes.updated.filter((w) => w.table === 'action_candidates'),
  ];

  it('queues a finding it cannot act on, instead of only logging it as evidence', async () => {
    const writes = mockDb({
      signals: [signal({ id: 'newcomer', impact: 'medium' })],
      activeActions: [{ id: 'a1', dedup_key: 'recover_visibility', status: 'in_progress' }],
    });

    const summary = await generateActionsForBrand(BRAND, { now: NOW, sources: ALL_SOURCES });

    expect(summary.created).toBe(0);
    expect(summary.refreshed).toBe(1);
    expect(summary.queued).toBe(1);

    const queued = writes.inserted.find((w) => w.table === 'action_candidates');
    expect(queued.rows[0]).toMatchObject({
      brand_id: BRAND,
      definition_id: 'recover_visibility',
      status: 'waiting',
      signal_ids: ['newcomer'],
    });
  });

  it('promotes what it queued once the slot is free', async () => {
    const writes = mockDb({ signals: [signal()] });

    const summary = await generateActionsForBrand(BRAND, { now: NOW, sources: ALL_SOURCES });

    expect(summary.created).toBe(1);
    expect(writes.inserted.find((w) => w.table === 'actions')).toBeDefined();
    const promoted = writes.updated.filter(
      (w) => w.table === 'action_candidates' && w.patch.status === 'promoted',
    );
    expect(promoted).toHaveLength(1);
    expect(promoted[0].patch.promoted_action_id).toBe('new-actions');
  });

  /**
   * The clock that decides priority. A candidate that has been waiting since
   * last week must not look like one found tonight, or the age term — the
   * only thing stopping a quiet finding starving — never fires.
   */
  it('keeps the date a waiting candidate was first found', async () => {
    const writes = mockDb({
      signals: [signal()],
      candidates: [
        {
          id: 'c1',
          definition_id: 'recover_visibility',
          first_seen_at: daysAgo(9),
          signal_ids: [],
        },
      ],
    });

    await generateActionsForBrand(BRAND, { now: NOW, sources: ALL_SOURCES });

    const refresh = writes.updated.find(
      (w) => w.table === 'action_candidates' && w.patch.status === 'waiting',
    );
    expect(refresh.patch.first_seen_at).toBe(daysAgo(9));
    expect(refresh.patch.last_seen_at).toBe(NOW.toISOString());
  });

  it('does not queue a signal an active action was created from', async () => {
    const writes = mockDb({
      signals: [signal({ action_id: 'a1' })],
      activeActions: [
        {
          id: 'a1',
          dedup_key: 'recover_visibility',
          status: 'new',
          baseline: { signals: [{ id: 's1' }] },
        },
      ],
    });

    const summary = await generateActionsForBrand(BRAND, { now: NOW, sources: ALL_SOURCES });

    expect(summary.queued).toBe(0);
    expect(queueWrites(writes).filter((w) => w.rows || w.patch.status === 'waiting')).toHaveLength(
      0,
    );
  });

  /**
   * A signal linked to an active action after it was created is its evidence,
   * not its scope. It used to leave the queue the night after it was linked
   * and the candidate went stale, so the next cycle never covered it.
   */
  it('keeps a newcomer queued on the nights after it was linked', async () => {
    const writes = mockDb({
      signals: [signal({ id: 'newcomer', action_id: 'a1', impact: 'medium' })],
      activeActions: [
        {
          id: 'a1',
          dedup_key: 'recover_visibility',
          status: 'in_progress',
          baseline: { signals: [{ id: 'original' }] },
        },
      ],
    });

    const summary = await generateActionsForBrand(BRAND, { now: NOW, sources: ALL_SOURCES });

    expect(summary.queued).toBe(1);
    expect(summary.stale).toBe(0);
    const queued = writes.inserted.find((w) => w.table === 'action_candidates');
    expect(queued.rows[0].signal_ids).toEqual(['newcomer']);
    // Already its evidence: not linked again.
    expect(writes.updated.some((w) => w.table === 'signals')).toBe(false);
  });

  /**
   * Stale rather than deleted: the queue is a record of what the engine found,
   * and a condition that returns should come back with a fresh clock rather
   * than inherit the patience of a finding that ended.
   */
  it('stales a candidate whose signals are gone', async () => {
    const writes = mockDb({
      signals: [],
      candidates: [
        {
          id: 'c1',
          definition_id: 'recover_visibility',
          first_seen_at: daysAgo(3),
          signal_ids: [],
        },
      ],
    });

    const summary = await generateActionsForBrand(BRAND, { now: NOW, sources: ALL_SOURCES });

    expect(summary.stale).toBe(1);
    expect(
      writes.updated.some((w) => w.table === 'action_candidates' && w.patch.status === 'stale'),
    ).toBe(true);
  });

  /** A finding that cannot be acted on for any reason is still recorded as
   *  found — the queue is written before promotion is even considered. */
  it('queues a resting definition rather than dropping the night', async () => {
    const writes = mockDb({
      signals: [signal()],
      closedActions: [
        { dedup_key: 'recover_visibility', completed_at: daysAgo(1), updated_at: daysAgo(1) },
      ],
    });

    const summary = await generateActionsForBrand(BRAND, { now: NOW, sources: ALL_SOURCES });

    expect(summary.created).toBe(0);
    expect(summary.resting).toBe(1);
    expect(summary.queued).toBe(1);
    expect(writes.inserted.find((w) => w.table === 'action_candidates')).toBeDefined();
  });

  it('queues an ineligible definition too', async () => {
    const writes = mockDb({ signals: [signal({ kind: 'page_opportunity', impact: 'medium' })] });

    const summary = await generateActionsForBrand(BRAND, {
      now: NOW,
      sources: new Set(['tracking']),
    });

    expect(summary.created).toBe(0);
    expect(summary.ineligible).toBe(1);
    expect(writes.inserted.find((w) => w.table === 'action_candidates').rows[0]).toMatchObject({
      definition_id: 'capture_ai_traffic',
      status: 'waiting',
    });
  });

  it('scores every candidate it writes', async () => {
    const writes = mockDb({ signals: [signal()] });

    await generateActionsForBrand(BRAND, { now: NOW, sources: ALL_SOURCES });

    const row = writes.inserted.find((w) => w.table === 'action_candidates').rows[0];
    expect(Number.isFinite(row.priority)).toBe(true);
    expect(row.priority).toBeGreaterThan(0);
  });
});

/**
 * AC-006: every action carries a priority score, and the queue is ordered by
 * it. Quantity is not priority — the spec's own example is forty-seven
 * repetitive low-demand signals against one high-demand commercial loss.
 */
describe('the priority score', () => {
  const VOLUMES = [
    ...Array.from({ length: 47 }, (_, i) => ({
      prompt_id: `tail-${i}`,
      est_ai_volume: 5,
      intent: 'what-is',
      fetched_at: NOW.toISOString(),
    })),
    { prompt_id: 'hot', est_ai_volume: 2000, intent: 'comparison', fetched_at: NOW.toISOString() },
  ];

  it('promotes one high-demand commercial loss before forty-seven low-demand gaps', async () => {
    const spent = Array.from({ length: maxNewActionsPerDay - 1 }, (_, i) => ({
      id: `spent-${i}`,
      dedup_key: `unrelated-${i}`,
      status: 'new',
      created_at: NOW.toISOString(),
    }));
    const writes = mockDb({
      signals: [
        // Same impact as the loss, and far more of them.
        ...Array.from({ length: 47 }, (_, i) =>
          signal({
            id: `gap-${i}`,
            kind: 'uncovered_demand',
            impact: 'high',
            payload: { entity: 'prompts', targets: [{ id: `tail-${i}`, volume: 5 }] },
          }),
        ),
        signal({
          id: 'loss',
          kind: 'lost_citations',
          impact: 'high',
          payload: { promptId: 'hot', promptText: 'Best AI rank tracker?' },
        }),
      ],
      activeActions: spent,
      promptVolumes: VOLUMES,
    });

    const summary = await generateActionsForBrand(BRAND, {
      now: NOW,
      sources: new Set([...ALL_SOURCES, 'volumes']),
    });

    expect(summary.created).toBe(1);
    const opened = writes.inserted.find((w) => w.table === 'actions').rows[0];
    expect(opened.kind).toBe('recover_lost_citations');
    expect(opened.priority_reason).toMatchObject({
      change: 'lost',
      demand: 'high',
      commercial: true,
      heldBefore: true,
    });
    // The queue holds the gaps, scored below it.
    const queued = writes.inserted
      .filter((w) => w.table === 'action_candidates')
      .flatMap((w) => w.rows);
    const byDefinition = Object.fromEntries(queued.map((r) => [r.definition_id, r.priority]));
    expect(byDefinition.recover_lost_citations).toBeGreaterThan(
      byDefinition.create_content_for_demand,
    );
  });

  it('works out every active action again from its evidence', async () => {
    const writes = mockDb({
      signals: [
        signal({
          id: 's9',
          action_id: 'a1',
          kind: 'lost_citations',
          source: ['ai_results'],
          detected_at: daysAgo(2),
          payload: { promptId: 'hot' },
        }),
      ],
      activeActions: [
        {
          id: 'a1',
          dedup_key: 'recover_lost_citations',
          status: 'in_progress',
          created_at: daysAgo(5),
          kind: 'recover_lost_citations',
          category: 'recover',
          impact: 'high',
          payload: {},
          // Its own scope: the signal is its evidence, not a new subject.
          baseline: { signals: [{ id: 's9' }] },
        },
      ],
      promptVolumes: VOLUMES,
    });

    const summary = await generateActionsForBrand(BRAND, { now: NOW, sources: ALL_SOURCES });

    expect(summary.rescored).toBe(1);
    const patch = writes.updated.find((w) => w.table === 'actions' && 'priority_score' in w.patch);
    expect(patch.patch).toMatchObject({
      priority_level: expect.any(String),
      priority_reason: expect.objectContaining({ change: 'lost', days: 2 }),
    });
    // A priority refresh is not an edit: the action's updated_at stays put.
    expect(patch.patch).not.toHaveProperty('updated_at');
  });

  it('keeps the night going when a priority cannot be saved', async () => {
    mockDb({
      signals: [],
      activeActions: [
        {
          id: 'a1',
          dedup_key: 'recover_lost_citations',
          status: 'new',
          created_at: daysAgo(1),
          kind: 'recover_lost_citations',
          category: 'recover',
          impact: 'high',
          payload: {},
        },
      ],
      failActionUpdates: true,
    });

    const summary = await generateActionsForBrand(BRAND, { now: NOW, sources: ALL_SOURCES });
    expect(summary.rescored).toBe(0);
  });
});

describe('a new subject beside an open action of its kind', () => {
  const open = (over = {}) => ({
    id: 'a1',
    dedup_key: 'recover_visibility',
    kind: 'recover_visibility',
    status: 'in_progress',
    created_at: daysAgo(10),
    baseline: { signals: [{ id: 'old' }] },
    ...over,
  });

  it('opens an action of its own, keyed #2, leaving the open one as it is', async () => {
    const writes = mockDb({
      signals: [signal({ id: 'old', action_id: 'a1' }), signal({ id: 'n1' }), signal({ id: 'n2' })],
      activeActions: [open()],
    });

    const summary = await generateActionsForBrand(BRAND, { now: NOW });

    expect(summary.created).toBe(1);
    const action = writes.inserted.find((w) => w.table === 'actions').rows[0];
    expect(action.dedup_key).toBe('recover_visibility#2');
    // Its scope is the new subject only, never the open action's.
    expect(action.baseline.signals.map((s) => s.id)).toEqual(['n1', 'n2']);
    expect(writes.updated.some((w) => w.patch.dismiss_reason)).toBe(false);
  });

  it('opens one for a lone signal of high impact, not for a lone lower one', async () => {
    let writes = mockDb({ signals: [signal({ id: 'n1' })], activeActions: [open()] });
    expect((await generateActionsForBrand(BRAND, { now: NOW })).created).toBe(1);

    writes = mockDb({
      signals: [signal({ id: 'n1', impact: 'medium' })],
      activeActions: [open()],
    });
    const summary = await generateActionsForBrand(BRAND, { now: NOW });
    expect(summary).toMatchObject({ created: 0, refreshed: 1 });
    expect(writes.inserted.find((w) => w.table === 'actions')).toBeUndefined();
  });

  it('stops at the open actions a kind may have, linking newcomers as evidence', async () => {
    const writes = mockDb({
      signals: [signal({ id: 'n1' }), signal({ id: 'n2' })],
      activeActions: [
        open(),
        open({ id: 'a2', dedup_key: 'recover_visibility#2', baseline: { signals: [] } }),
        open({ id: 'a3', dedup_key: 'recover_visibility#3', baseline: { signals: [] } }),
      ],
    });

    const summary = await generateActionsForBrand(BRAND, { now: NOW });

    expect(summary.created).toBe(0);
    expect(writes.inserted.find((w) => w.table === 'actions')).toBeUndefined();
    expect(
      writes.inserted.some(
        (w) => w.table === 'action_events' && w.rows[0].event === 'signals_linked',
      ),
    ).toBe(true);
  });

  it('ignores the rest window of a closed cycle while one of its kind is open', async () => {
    const writes = mockDb({
      signals: [signal({ id: 'n1' })],
      activeActions: [open()],
      closedActions: [
        { dedup_key: 'recover_visibility#2', completed_at: daysAgo(1), created_at: daysAgo(9) },
      ],
    });
    const summary = await generateActionsForBrand(BRAND, { now: NOW });
    expect(summary.created).toBe(1);
    expect(writes.inserted.find((w) => w.table === 'actions').rows[0].dedup_key).toBe(
      'recover_visibility#2',
    );
  });

  it('rests the kind after a closed #2 cycle when none is open', async () => {
    mockDb({
      signals: [signal({ id: 'n1' })],
      closedActions: [
        { dedup_key: 'recover_visibility#2', completed_at: daysAgo(1), created_at: daysAgo(9) },
      ],
    });
    const summary = await generateActionsForBrand(BRAND, { now: NOW });
    expect(summary).toMatchObject({ created: 0, resting: 1 });
  });
});

describe('slot keys', () => {
  it('numbers further open cycles of a definition', () => {
    expect(nextSlotKey('k', [])).toBe('k');
    expect(nextSlotKey('k', [{ dedup_key: 'k' }])).toBe('k#2');
    expect(nextSlotKey('k', [{ dedup_key: 'k' }, { dedup_key: 'k#2' }])).toBe('k#3');
    expect(nextSlotKey('k', [{ dedup_key: 'k#2' }])).toBe('k');
    expect(slotDefinition('k#3')).toBe('k');
    expect(slotDefinition('k')).toBe('k');
  });

  it('opens an extra cycle for enough newcomers, or one of high impact', () => {
    expect(opensExtraCycle([{ impact: 'low' }, { impact: 'low' }])).toBe(true);
    expect(opensExtraCycle([{ impact: 'high' }])).toBe(true);
    expect(opensExtraCycle([{ impact: 'medium' }])).toBe(false);
  });
});

/**
 * AC queue 0 (12-10): definitions that planned the same work are merged, and
 * F01 is the fixes' fallback.
 */
describe('merged and fallback definitions', () => {
  const created = (writes) =>
    writes.inserted.filter((w) => w.table === 'actions').flatMap((w) => w.rows);

  it('gives a gaining competitor one action, from the pulse and the library alike', async () => {
    const writes = mockDb({
      signals: [
        signal({
          id: 'surge',
          kind: 'competitor_surge',
          payload: { competitorId: 'c1', competitorName: 'Rival' },
        }),
        signal({
          id: 'momentum',
          kind: 'competitor_momentum',
          impact: 'medium',
          payload: { targets: [{ id: 'c1', label: 'Rival' }] },
        }),
      ],
    });

    const summary = await generateActionsForBrand(BRAND, { now: NOW, sources: ALL_SOURCES });

    expect(summary.created).toBe(1);
    expect(created(writes)).toHaveLength(1);
    expect(created(writes)[0]).toMatchObject({
      kind: 'respond_to_competitor_momentum',
      // The surge's impact still counts.
      impact: 'high',
      payload: { targetCount: 1, competitorNames: ['Rival'] },
    });
    expect(created(writes)[0].baseline.signals).toHaveLength(2);
  });

  const lowScores = (...urls) =>
    signal({
      id: 'low',
      kind: 'audit_low_score',
      impact: 'medium',
      payload: { urls: urls.map((url) => ({ url, score: 0.3 })) },
    });
  const structuredData = (url) =>
    signal({
      id: 'schema',
      kind: 'structured_data_issue',
      impact: 'medium',
      payload: { targets: [{ id: url, label: url }] },
    });

  it('lists only the low-scoring pages no specific fix names', async () => {
    const writes = mockDb({
      signals: [
        lowScores('https://a.example/x/', 'https://a.example/y'),
        structuredData('https://a.example/x'),
      ],
    });

    await generateActionsForBrand(BRAND, { now: NOW, sources: ALL_SOURCES });

    const byKind = new Map(created(writes).map((row) => [row.kind, row]));
    expect(byKind.get('fix_structured_data')?.payload.targets).toEqual([
      { id: 'https://a.example/x', label: 'https://a.example/x' },
    ]);
    expect(byKind.get('fix_low_scores')?.payload).toMatchObject({
      targets: [{ id: 'https://a.example/y' }],
      pageCount: 1,
    });
  });

  it('keeps the low scores a signal when a specific fix names every page', async () => {
    const writes = mockDb({
      signals: [lowScores('https://a.example/x'), structuredData('https://a.example/x')],
    });

    const summary = await generateActionsForBrand(BRAND, { now: NOW, sources: ALL_SOURCES });

    expect(created(writes).map((row) => row.kind)).toEqual(['fix_structured_data']);
    expect(summary.held).toBe(1);
  });
});

/** AC queue 1: a technical fix is published only with steps that name its pages. */
describe('steps that name their targets', () => {
  const schema = (targets) =>
    signal({ id: 'schema', kind: 'structured_data_issue', impact: 'medium', payload: { targets } });

  it('writes the structured data fix’s steps about its pages', async () => {
    const writes = mockDb({
      signals: [schema([{ id: 'https://site.example/p', label: 'https://site.example/p' }])],
    });

    const summary = await generateActionsForBrand(BRAND, { now: NOW, sources: ALL_SOURCES });

    expect(summary.created).toBe(1);
    const tasks = writes.inserted.find((w) => w.table === 'action_tasks').rows;
    expect(tasks.map((row) => row.title)).toContain('Fix the structured data on /p');
  });

  /** AC queue 1b: the work context is read for the action's kind. */
  it('names the checks a low-scoring page fails, read from its latest audit', async () => {
    const writes = mockDb({
      signals: [
        signal({
          id: 'low',
          kind: 'audit_low_score',
          impact: 'medium',
          payload: { urls: [{ url: 'https://site.example/slow', score: 0.3 }] },
        }),
      ],
      tables: {
        site_audits: [
          {
            id: 'a1',
            url: 'https://site.example/slow',
            final_url: null,
            completed_at: '2026-12-01',
          },
        ],
        audit_signal_results: [{ audit_id: 'a1', signal_key: 'freshness' }],
      },
    });

    const summary = await generateActionsForBrand(BRAND, { now: NOW, sources: ALL_SOURCES });

    expect(summary.created).toBe(1);
    const tasks = writes.inserted.find((w) => w.table === 'action_tasks').rows;
    const audit = tasks.find((row) => row.task_key === 'analyze_site_audit');
    expect(JSON.stringify(audit.details)).toMatch(/Note where each of these fails: \w/);
  });

  it('holds one whose pages have no address to write its steps about', async () => {
    const writes = mockDb({ signals: [schema([{ id: 'pricing', label: 'Pricing' }])] });

    const summary = await generateActionsForBrand(BRAND, { now: NOW, sources: ALL_SOURCES });

    expect(summary).toMatchObject({ created: 0, held: 1 });
    expect(writes.inserted.find((w) => w.table === 'actions')).toBeUndefined();
  });
});

/** AC queue 2: an AI traffic action's steps name its pages and their AI visits. */
describe('AI traffic steps that name their targets', () => {
  it('writes the AI visits to the page, and where they came from', async () => {
    const page = 'https://site.example/pricing';
    const writes = mockDb({
      signals: [
        signal({
          id: 'slip',
          kind: 'ai_traffic_slipping',
          impact: 'medium',
          payload: {
            entity: 'pages',
            targets: [{ id: page, label: page, before: 40, now: 12 }],
            referrals: [
              {
                page,
                sessions: 12,
                before: 40,
                platforms: [{ platform: 'chatgpt.com', sessions: 12, before: 40 }],
              },
            ],
          },
        }),
      ],
    });

    // P03 needs AI visits counted (ai_traffic).
    const sources = new Set([...ALL_SOURCES, 'ai_traffic']);
    const summary = await generateActionsForBrand(BRAND, { now: NOW, sources });

    expect(summary.created).toBe(1);
    const tasks = writes.inserted.find((w) => w.table === 'action_tasks').rows;
    const traffic = tasks.find((row) => row.task_key === 'analyze_ai_traffic');
    expect(traffic.title).toBe('Read the AI visits to /pricing');
    expect(JSON.stringify(traffic.details)).toContain('fell from 40 to 12');
    expect(JSON.stringify(traffic.details)).toContain('ChatGPT');
  });
});

/** AC queue 3: a competitor action's steps name its lead, and the brand's page for it. */
describe('competitor steps that name their targets', () => {
  const P1 = '11111111-1111-4111-8111-111111111111';

  it('writes where the competitor leads, and the page the prompt targets', async () => {
    const writes = mockDb({
      signals: [
        signal({
          id: 'lead',
          kind: 'competitor_leads',
          impact: 'medium',
          previous_value: 40,
          current_value: 95,
          payload: {
            competitorName: 'Rival One',
            competitorId: 'c1',
            entity: 'competitors',
            targets: [{ id: 'c1', label: 'Rival One' }],
            positions: [
              {
                promptId: P1,
                promptText: 'best crm for agencies',
                platform: 'chatgpt-web',
                competitor: { now: 1.5, before: 2 },
                you: { now: null, before: 4 },
              },
            ],
            winningSources: [{ domain: 'reviews.example', answers: 7, answersRead: 12 }],
          },
        }),
      ],
      tables: {
        prompts: [{ id: P1, text: 'best crm for agencies' }],
        prompt_target_urls: [
          { prompt_id: P1, url: 'https://site.example/guides/crm', created_at: '2026-12-01' },
        ],
      },
    });

    const summary = await generateActionsForBrand(BRAND, { now: NOW, sources: ALL_SOURCES });

    expect(summary.created).toBe(1);
    const tasks = writes.inserted.find((w) => w.table === 'action_tasks').rows;
    const visibility = tasks.find((row) => row.task_key === 'analyze_competitor_visibility');
    expect(JSON.stringify(visibility.details)).toContain(
      'Rival One has 95 mentions in AI answers, you have 40',
    );
    const optimize = tasks.find((row) => row.task_key === 'optimize_content');
    expect(optimize.title).toBe('Update /guides/crm to answer “best crm for agencies”');
  });
});

describe('third-party source steps that name their site', () => {
  const P1 = '11111111-1111-4111-8111-111111111111';

  it('writes the site, its figures and pages, and the competitor named there', async () => {
    const writes = mockDb({
      signals: [
        signal({
          id: 'source',
          kind: 'competitor_winning_source',
          impact: 'medium',
          previous_value: 0,
          current_value: 14,
          change_value: 9,
          payload: {
            domain: 'reviews.example',
            prompts: 4,
            results: 14,
            role: 'review',
            entity: 'sources',
            targets: [{ id: 'reviews.example', label: 'reviews.example' }],
            exampleUrls: [{ url: 'https://reviews.example/best-crm', answers: 8 }],
            examplePrompts: [{ id: P1, text: 'best crm for agencies', answers: 6 }],
          },
        }),
      ],
      tables: {
        prompt_results: [
          {
            competitor_mentions: [{ competitor_id: 'c1', mention_count: 2 }],
            citations: [{ url: 'https://www.reviews.example/best-crm' }],
          },
        ],
        competitors: [{ id: 'c1', name: 'Rival One' }],
      },
    });

    const summary = await generateActionsForBrand(BRAND, { now: NOW, sources: ALL_SOURCES });

    expect(summary.created).toBe(1);
    const tasks = writes.inserted.find((w) => w.table === 'action_tasks').rows;
    const analyze = tasks.find((row) => row.task_key === 'analyze_third_party_sources');
    expect(analyze.title).toBe('See how AI answers use reviews.example');
    const how = JSON.stringify(analyze.details);
    expect(how).toContain(
      'reviews.example is cited in 14 AI answers to your prompts: none names you, and a competitor is named in 9',
    );
    expect(how).toContain('Rival One is named in 1 of the 1 latest answers citing reviews.example');
    const path = tasks.find((row) => row.task_key === 'identify_inclusion_path');
    expect(JSON.stringify(path.details)).toContain(
      'Check whether you have a listing on reviews.example',
    );
    const outreach = tasks.find((row) => row.task_key === 'prepare_outreach');
    expect(JSON.stringify(outreach.details)).toContain('reviews.example/best-crm');
  });
});

describe('search steps that name their queries', () => {
  const P1 = '11111111-1111-4111-8111-111111111111';

  it('writes the query, its clicks and the page its prompt targets', async () => {
    const writes = mockDb({
      signals: [
        signal({
          id: 'decline',
          kind: 'gsc_decline',
          impact: 'medium',
          current_value: 1,
          payload: {
            entity: 'queries',
            targets: [
              {
                id: 'crm for agencies',
                label: 'crm for agencies',
                impressions: 4200,
                clicks: 38,
                prompt: 'best crm for agencies',
                promptId: P1,
                position: 4.3,
                prevClicks: 120,
              },
            ],
          },
        }),
      ],
      tables: {
        prompts: [{ id: P1, text: 'best crm for agencies' }],
        prompt_target_urls: [
          { prompt_id: P1, url: 'https://site.example/guides/crm', created_at: '2026-12-01' },
        ],
      },
    });

    const summary = await generateActionsForBrand(BRAND, {
      now: NOW,
      sources: new Set([...ALL_SOURCES, 'search_console']),
    });

    expect(summary.created).toBe(1);
    const tasks = writes.inserted.find((w) => w.table === 'action_tasks').rows;
    const demand = tasks.find((row) => row.task_key === 'analyze_gsc_demand');
    expect(demand.title).toBe('See how people search for “crm for agencies” in Google');
    expect(JSON.stringify(demand.details)).toContain('Clicks fell from 120 to 38');
    const validate = tasks.find((row) => row.task_key === 'validate_gsc');
    expect(JSON.stringify(validate.details)).toContain(
      'Clicks on “crm for agencies” are back to 120 a week.',
    );
    const pages = tasks.find((row) => row.task_key === 'identify_target_pages');
    expect(pages.title).toContain('/guides/crm');
  });
});

describe('country steps that name the region and its prompts', () => {
  const P1 = '11111111-1111-4111-8111-111111111111';

  it('writes the region, both rates and the prompts named elsewhere first', async () => {
    const writes = mockDb({
      signals: [
        signal({
          id: 'country',
          kind: 'country_gap',
          impact: 'medium',
          previous_value: 48,
          current_value: 12.5,
          payload: {
            entity: 'regions',
            targets: [{ id: 'DE', label: 'DE' }],
            region: 'DE',
            bestRegion: 'US-CA',
          },
        }),
      ],
      tables: {
        prompts: [{ id: P1, text: 'best crm for agencies' }],
        insights_prompt_daily: [
          { prompt_id: P1, day: '2026-09-15', region: 'DE', has_mention: false },
          { prompt_id: P1, day: '2026-09-15', region: 'US-CA', has_mention: true },
        ],
      },
    });

    const summary = await generateActionsForBrand(BRAND, { now: NOW, sources: ALL_SOURCES });

    expect(summary.created).toBe(1);
    const tasks = writes.inserted.find((w) => w.table === 'action_tasks').rows;
    const gap = tasks.find((row) => row.task_key === 'analyze_country_gap');
    expect(gap.title).toBe('See why AI names you less in Germany');
    expect(JSON.stringify(gap.details)).toContain(
      'You’re named in 12.5% of AI answers in Germany, against 48% in California',
    );
    expect(JSON.stringify(gap.details)).toContain('without naming you: “best crm for agencies”');
    const validate = tasks.find((row) => row.task_key === 'validate_country_visibility');
    expect(JSON.stringify(validate.details)).toContain(
      'You’re named in more than 12.5% of AI answers in Germany.',
    );
  });
});
