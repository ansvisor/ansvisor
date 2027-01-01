// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FakeSupabase } from '@/lib/chat/testing/fake-supabase';

/**
 * When the plan's prompt locations shrink, the newest tracked prompts past
 * the new limit wait (plan full) (00535; owner decision 5, 2026-11-18).
 */

vi.mock('@/lib/supabase/admin', async () => ({
  supabaseAdmin: (await import('@/lib/chat/testing/fake-supabase')).createFakeSupabase(),
}));

const { supabaseAdmin } = await import('@/lib/supabase/admin');
const db = supabaseAdmin as unknown as FakeSupabase;
const { fitResumedBrand, promptsToWait, resumeTracking, waitOverCapacity, waitOverSlots } =
  await import('./prompt-capacity');

describe('promptsToWait', () => {
  const p = (id: string, regions: string[] | null = null) => ({ id, regions });

  it('takes the newest first until the rest fit, counting each location', () => {
    // Newest first: c (3 locations), b (1), a (2) = 6 tracked.
    const tracked = [p('c', ['US', 'GB', 'DE']), p('b'), p('a', ['US', 'TR'])];
    expect(promptsToWait(tracked, 6)).toEqual([]);
    expect(promptsToWait(tracked, 5)).toEqual(['c']);
    expect(promptsToWait(tracked, 3)).toEqual(['c']);
    expect(promptsToWait(tracked, 2)).toEqual(['c', 'b']);
    expect(promptsToWait(tracked, 0)).toEqual(['c', 'b', 'a']);
  });

  it('never trims an unlimited plan', () => {
    expect(promptsToWait([p('a'), p('b')], -1)).toEqual([]);
  });
});

describe('waitOverCapacity', () => {
  const ORG = 'org1';
  const NOW = new Date('2026-11-19T09:00:00Z');
  const prompt = (
    id: string,
    set: string,
    created: string,
    active = true,
    regions: string[] | null = null,
  ) => ({
    id,
    prompt_set_id: set,
    created_at: created,
    is_active: active,
    waiting_since: null,
    regions,
  });

  beforeEach(() => {
    db.failures = {};
    db.tables = {
      brands: [
        { id: 'b1', organization_id: ORG, is_demo: false, is_active: true, pitch_expires_at: null },
        {
          id: 'demo',
          organization_id: ORG,
          is_demo: true,
          is_active: true,
          pitch_expires_at: null,
        },
        {
          id: 'other',
          organization_id: 'org2',
          is_demo: false,
          is_active: true,
          pitch_expires_at: null,
        },
      ],
      prompt_sets: [
        { id: 's1', brand_id: 'b1' },
        { id: 'sdemo', brand_id: 'demo' },
        { id: 's2', brand_id: 'other' },
      ],
      prompts: [
        prompt('old', 's1', '2026-10-01T00:00:00Z', true, ['US', 'GB']),
        prompt('mid', 's1', '2026-11-01T00:00:00Z'),
        prompt('new', 's1', '2026-11-10T00:00:00Z'),
        prompt('paused', 's1', '2026-11-15T00:00:00Z', false),
        // The demo brand and another organization never count.
        prompt('demo', 'sdemo', '2026-11-18T00:00:00Z'),
        prompt('theirs', 's2', '2026-11-18T00:00:00Z'),
      ],
    };
  });

  const row = (id: string) => db.tables.prompts.find((r) => r.id === id)!;

  it('makes the newest tracked prompts wait until the rest fit', async () => {
    // 4 locations tracked (old 2, mid 1, new 1); the limit drops to 2.
    await expect(waitOverCapacity(ORG, 2, NOW)).resolves.toBe(2);
    expect(row('new')).toMatchObject({ is_active: false, waiting_since: NOW.toISOString() });
    expect(row('mid')).toMatchObject({ is_active: false, waiting_since: NOW.toISOString() });
    expect(row('old')).toMatchObject({ is_active: true, waiting_since: null });
    // A paused prompt stays paused, not waiting; others' prompts are untouched.
    expect(row('paused')).toMatchObject({ is_active: false, waiting_since: null });
    expect(row('demo').is_active).toBe(true);
    expect(row('theirs').is_active).toBe(true);
  });

  it('counts a weekly prompt a fifth only where the plan has weekly tracking (00659)', async () => {
    vi.stubEnv('NEXT_PUBLIC_IS_CLOUD', 'true');
    try {
      for (const id of ['mid', 'new']) Object.assign(row(id), { tracking_frequency: 'weekly' });
      // Growth: old 2 + mid 0.2 + new 0.2 fit in 3.
      db.tables.organizations = [{ id: ORG, plan: 'growth', weekly_tracking: null }];
      await expect(waitOverCapacity(ORG, 3, NOW)).resolves.toBe(0);
      // Staff turned it off: they count as daily again, 4 past 3.
      db.tables.organizations = [{ id: ORG, plan: 'growth', weekly_tracking: 'off' }];
      await expect(waitOverCapacity(ORG, 3, NOW)).resolves.toBe(1);
      expect(row('new').is_active).toBe(false);
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it('changes nothing within the limit, or on an unlimited plan', async () => {
    await expect(waitOverCapacity(ORG, 4, NOW)).resolves.toBe(0);
    await expect(waitOverCapacity(ORG, -1, NOW)).resolves.toBe(0);
    expect(db.tables.prompts.filter((r) => r.waiting_since)).toEqual([]);
  });

  it('throws on a failed read, for the caller to log', async () => {
    db.failures = { prompts: { message: 'down' } };
    await expect(waitOverCapacity(ORG, 2, NOW)).rejects.toThrow('down');
  });
});

describe('waitOverSlots', () => {
  const ORG = 'org1';
  const NOW = new Date('2026-11-27T09:00:00Z');
  const prompt = (
    id: string,
    created: string,
    platforms: string[],
    extra: Record<string, unknown> = {},
  ) => ({
    id,
    prompt_set_id: 's1',
    created_at: created,
    is_active: true,
    waiting_since: null,
    regions: null,
    models: [],
    platforms,
    waiting_platforms: [],
    ...extra,
  });

  beforeEach(() => {
    db.failures = {};
    db.tables = {
      brands: [
        { id: 'b1', organization_id: ORG, is_demo: false, is_active: true, pitch_expires_at: null },
      ],
      prompt_sets: [{ id: 's1', brand_id: 'b1' }],
      prompts: [
        prompt('old', '2026-10-01T00:00:00Z', ['chatgpt-web', 'claude-web']),
        prompt('new', '2026-11-10T00:00:00Z', ['chatgpt-web', 'claude-web']),
        prompt('grok', '2026-11-12T00:00:00Z', ['grok-web']),
      ],
    };
  });

  const row = (id: string) => db.tables.prompts.find((r) => r.id === id)!;

  it('lets the newest wait on a platform past its slots, and a prompt with nothing left wait whole', async () => {
    const slots = { 'chatgpt-web': 250, 'claude-web': 1 };
    await expect(waitOverSlots(ORG, slots, NOW)).resolves.toBe(2);
    expect(row('new')).toMatchObject({
      platforms: ['chatgpt-web'],
      waiting_platforms: ['claude-web'],
      is_active: true,
    });
    expect(row('old')).toMatchObject({ platforms: ['chatgpt-web', 'claude-web'] });
    // Grok has no slots: it waits, and the prompt has nothing else to run.
    expect(row('grok')).toMatchObject({
      platforms: [],
      waiting_platforms: ['grok-web'],
      is_active: false,
      waiting_since: NOW.toISOString(),
    });
  });

  it('changes nothing without per-platform slots or within them', async () => {
    await expect(waitOverSlots(ORG, undefined, NOW)).resolves.toBe(0);
    db.tables.prompts = db.tables.prompts.filter((r) => r.id !== 'grok');
    await expect(waitOverSlots(ORG, { 'chatgpt-web': 250, 'claude-web': 2 }, NOW)).resolves.toBe(0);
  });
});

describe('runs per day when the plan shrinks (00638)', () => {
  it('counts each run of a prompt on more than one', () => {
    // 3 runs × 2 locations = 6, plus 1: past 6, the newest waits.
    expect(
      promptsToWait(
        [
          { id: 'new', regions: ['TR'] },
          { id: 'old', regions: ['TR', 'DE'], daily_runs: 3 },
        ],
        6,
      ),
    ).toEqual(['new']);
    expect(promptsToWait([{ id: 'only', regions: ['TR'], daily_runs: 4 }], 3)).toEqual(['only']);
  });
});

describe('a paused brand (00810)', () => {
  const ORG = 'org1';
  const NOW = new Date('2026-12-30T09:00:00Z');
  const brand = (id: string, over: Record<string, unknown> = {}) => ({
    id,
    organization_id: ORG,
    is_demo: false,
    is_active: true,
    pitch_expires_at: null,
    staff_stopped_at: null,
    ...over,
  });
  const prompt = (id: string, set: string, day: string, platforms = ['chatgpt-web']) => ({
    id,
    prompt_set_id: set,
    created_at: `2026-12-${day}T00:00:00Z`,
    is_active: true,
    waiting_since: null,
    regions: null,
    models: [],
    platforms,
    waiting_platforms: [],
  });
  const row = (id: string) => db.tables.prompts.find((r) => r.id === id)!;
  const waits = () => db.tables.prompts.filter((r) => r.waiting_since).map((r) => r.id);
  const org = (over: Record<string, unknown>) => {
    db.tables.organizations = [
      { id: ORG, plan: 'enterprise', subscription_status: 'active', ...over },
    ];
  };

  beforeEach(() => {
    vi.stubEnv('NEXT_PUBLIC_IS_CLOUD', 'true');
    db.failures = {};
    db.tables = {
      brands: [brand('back'), brand('busy')],
      prompt_sets: [
        { id: 'sback', brand_id: 'back' },
        { id: 'sbusy', brand_id: 'busy' },
      ],
      prompts: [
        prompt('back-old', 'sback', '01'),
        prompt('back-new', 'sback', '02'),
        // Newer than the resumed brand's: it keeps its place all the same.
        prompt('busy-1', 'sbusy', '20'),
        prompt('busy-2', 'sbusy', '21'),
      ],
    };
    // As org_prompt_location_usage counts them: active brands' active prompts.
    db.rpcs = {
      org_prompt_location_usage: () =>
        [...db.tables.brands]
          .filter((b) => b.is_active)
          .map((b) => ({
            brand_id: b.id,
            locations: db.tables.prompts.filter(
              (p) => p.is_active && p.prompt_set_id === `s${b.id}`,
            ).length,
          })),
    };
    org({ plan_overrides: { maxPrompts: 3 } });
  });
  afterEach(() => vi.unstubAllEnvs());

  it('is left out when the plan shrinks: its prompts take no room and keep their state', async () => {
    db.tables.brands = [brand('back', { is_active: false }), brand('busy')];
    await expect(waitOverCapacity(ORG, 2, NOW)).resolves.toBe(0);
    await expect(waitOverCapacity(ORG, 1, NOW)).resolves.toBe(1);
    expect(waits()).toEqual(['busy-2']);
  });

  it('fits into the room left once resumed: only its own newest prompts wait', async () => {
    await expect(fitResumedBrand(ORG, 'back', NOW)).resolves.toBe(1);
    expect(waits()).toEqual(['back-new']);
    expect(row('back-new')).toMatchObject({
      is_active: false,
      waiting_since: NOW.toISOString(),
    });
  });

  it('waits whole when the others filled the plan, and never touches them, even past the limit', async () => {
    org({ plan_overrides: { maxPrompts: 1 } });
    await expect(fitResumedBrand(ORG, 'back', NOW)).resolves.toBe(2);
    expect(waits().sort()).toEqual(['back-new', 'back-old']);
  });

  it('changes nothing when there is room, or for a pitch project', async () => {
    org({ plan_overrides: { maxPrompts: 4 } });
    await expect(fitResumedBrand(ORG, 'back', NOW)).resolves.toBe(0);
    org({ plan_overrides: { maxPrompts: 1 } });
    db.tables.brands = [brand('back', { pitch_expires_at: '2027-01-05T00:00:00Z' }), brand('busy')];
    await expect(fitResumedBrand(ORG, 'back', NOW)).resolves.toBe(0);
    expect(waits()).toEqual([]);
  });

  it('lets its platforms past their slots wait, counting the other brands’ slots first', async () => {
    // Growth: Claude has no slots of its own but the 3 it bought; the other brand uses 2.
    org({ plan: 'growth', add_on_slots: { 'claude-web': 3 } });
    for (const p of db.tables.prompts) p.platforms = ['chatgpt-web', 'claude-web'];
    await expect(fitResumedBrand(ORG, 'back', NOW)).resolves.toBe(1);
    expect(row('back-new')).toMatchObject({
      is_active: true,
      platforms: ['chatgpt-web'],
      waiting_platforms: ['claude-web'],
    });
    for (const id of ['back-old', 'busy-1', 'busy-2']) {
      expect(row(id).platforms).toEqual(['chatgpt-web', 'claude-web']);
    }
  });

  describe('resumeTracking', () => {
    const paused = (id: string) => ({ ...row(id), is_active: false });

    it('starts paused brands and their oldest prompts, as far as the plan goes', async () => {
      org({ plan_overrides: { maxPrompts: 3, maxBrands: 2 } });
      db.tables.brands = [brand('back', { is_active: false }), brand('busy')];
      db.tables.prompts = [
        paused('back-old'),
        paused('back-new'),
        { ...row('busy-1') },
        { ...row('busy-2') },
      ];
      await expect(resumeTracking(ORG)).resolves.toBe(1);
      expect(db.tables.brands.every((b) => b.is_active)).toBe(true);
      expect(row('back-old')).toMatchObject({ is_active: true, waiting_since: null });
      expect(row('back-new').is_active).toBe(false);
    });

    it('leaves a brand staff stopped, and one past the plan’s brands, stopped', async () => {
      db.tables.brands = [
        brand('back', { is_active: false, staff_stopped_at: '2026-12-01T00:00:00Z' }),
        brand('busy'),
      ];
      await resumeTracking(ORG);
      expect(db.tables.brands[0].is_active).toBe(false);
      db.tables.brands[0].staff_stopped_at = null;
      org({ plan_overrides: { maxPrompts: 10, maxBrands: 1 } });
      await resumeTracking(ORG);
      expect(db.tables.brands[0].is_active).toBe(false);
    });

    it('starts nothing for a plan that ended', async () => {
      org({ subscription_status: 'canceled' });
      db.tables.brands = [brand('back', { is_active: false }), brand('busy')];
      await expect(resumeTracking(ORG)).resolves.toBe(0);
      expect(db.tables.brands[0].is_active).toBe(false);
    });
  });

  it('keeps every prompt of an ended plan, and throws when the plan can’t be read', async () => {
    org({ subscription_status: 'canceled', plan_overrides: { maxPrompts: 1 } });
    await expect(fitResumedBrand(ORG, 'back', NOW)).resolves.toBe(0);
    db.failures = { organizations: { message: 'down' } };
    await expect(fitResumedBrand(ORG, 'back', NOW)).rejects.toThrow('down');
    expect(waits()).toEqual([]);
  });
});
