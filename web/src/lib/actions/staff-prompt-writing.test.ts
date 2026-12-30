// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  parsePromptWriting,
  storedFromWriting,
  writingFromInput,
  writingFromStored,
} from '@/lib/staff-prompt-writing';

/** Staff's allowance of prompts AI writes for a workspace (00765): staff only, saved and logged. */

const ORG = '11111111-1111-4111-8111-111111111111';
const state = vi.hoisted(() => ({
  user: null as Record<string, unknown> | null,
  org: null as Record<string, unknown> | null,
  updates: [] as Record<string, unknown>[],
  inserts: [] as Record<string, unknown>[],
}));

vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({
    auth: { getUser: async () => ({ data: { user: state.user } }) },
  }),
}));
vi.mock('@/lib/supabase/admin', () => ({
  supabaseAdmin: {
    from: () => ({
      select: () => ({
        eq: () => ({ maybeSingle: async () => ({ data: state.org, error: null }) }),
      }),
      update: (row: Record<string, unknown>) => ({
        eq: async () => (state.updates.push(row), { error: null }),
      }),
      insert: async (row: Record<string, unknown>) => (state.inserts.push(row), { error: null }),
    }),
  },
}));

const { savePromptWriting } = await import('./staff-prompt-writing');

beforeEach(() => {
  vi.useFakeTimers({ now: new Date('2026-12-29T00:00:00Z') });
  vi.stubEnv('STAFF_EMAILS', 'staff@ansvisor.example');
  state.user = { email: 'staff@ansvisor.example', email_confirmed_at: '2026-01-01T00:00:00Z' };
  state.org = {
    id: ORG,
    subscription_status: 'active',
    subscription_ends_at: '2027-01-12T00:00:00Z',
    prompt_writing: {},
  };
  state.updates = [];
  state.inserts = [];
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

describe('savePromptWriting', () => {
  it('saves a lower allowance and extra until the count starts again, and logs who did it', async () => {
    const after = { enabled: true, monthly: 100, extra: 50 };
    expect(await savePromptWriting(ORG, after)).toEqual({ ok: true });
    expect(state.updates).toEqual([
      {
        prompt_writing: {
          monthly: 100,
          extra: { prompts: 50, until: '2027-01-12T00:00:00.000Z' },
        },
      },
    ]);
    expect(state.inserts[0]).toMatchObject({
      action: 'prompt_writing_changed',
      staff_email: 'staff@ansvisor.example',
      details: { after: { prompt_writing: after } },
    });
  });

  it('writes nothing for anyone but staff, for a wrong number, or without a change', async () => {
    const same = { enabled: true, monthly: null, extra: 0 };
    expect(await savePromptWriting(ORG, same)).toEqual({ ok: true });
    expect(await savePromptWriting(ORG, { ...same, monthly: -1 })).toEqual({
      ok: false,
      reason: 'invalid',
    });
    state.user = { email: 'someone@else.example', email_confirmed_at: '2026-01-01T00:00:00Z' };
    await expect(savePromptWriting(ORG, { ...same, enabled: false })).rejects.toThrow('Not found');
    expect(state.updates).toEqual([]);
    expect(state.inserts).toEqual([]);
  });
});

describe('the settings', () => {
  it('reads back what it stored, and drops extra once it ends', () => {
    const settings = { enabled: false, monthly: 0, extra: 10 };
    const until = new Date('2027-01-12T00:00:00Z');
    const stored = storedFromWriting(settings, until);
    expect(writingFromStored(stored)).toEqual(settings);
    expect(writingFromStored(stored, until).extra).toBe(0);
    expect(writingFromStored('junk')).toEqual({ enabled: true, monthly: null, extra: 0 });
  });

  it('reads the fields: grouped numbers, empty, and what is no number', () => {
    expect(writingFromInput('20.000', null)).toBe(20000);
    expect(writingFromInput(' ', null)).toBeNull();
    expect(writingFromInput('many', 0)).toBeUndefined();
    expect(parsePromptWriting({ enabled: true, monthly: 1.5, extra: 0 })).toBeNull();
  });
});
