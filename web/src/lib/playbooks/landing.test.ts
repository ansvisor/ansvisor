// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { FakeSupabase } from '@/lib/chat/testing/fake-supabase';

/**
 * The Action Center opens on the playbook until the brand's first wins are
 * complete, on Today after, and on Today when the brand or the playbook
 * can't be read.
 */

const h = vi.hoisted(() => ({
  db: null as FakeSupabase | null,
  cookie: undefined as string | undefined,
  playbook: null as unknown,
  fail: false,
}));
vi.mock('@/lib/supabase/server', () => ({ createClient: async () => h.db! }));
vi.mock('next/headers', () => ({
  cookies: async () => ({ get: () => (h.cookie ? { value: h.cookie } : undefined) }),
}));
const getPlaybook = vi.hoisted(() => vi.fn());
vi.mock('@/lib/actions/playbooks', () => ({ getPlaybook }));

const { createFakeSupabase } = await import('@/lib/chat/testing/fake-supabase');
const { actionCenterLanding } = await import('./landing');

const wins = (complete: number) => ({
  phases: [{ phase: 'win', complete, steps: [{}, {}, {}] }],
});

beforeEach(() => {
  h.db = createFakeSupabase();
  h.db.tables.brands = [
    { id: 'old', created_at: '2026-01-01', is_demo: false },
    { id: 'new', created_at: '2026-06-01', is_demo: false },
  ];
  h.cookie = undefined;
  getPlaybook.mockReset();
});

describe('actionCenterLanding', () => {
  it('opens the playbook of the brand on screen until its first wins are complete', async () => {
    h.cookie = 'old';
    getPlaybook.mockResolvedValue(wins(2));
    expect(await actionCenterLanding()).toBe('/dashboard/action-center/playbook');
    expect(getPlaybook).toHaveBeenCalledWith('old');
    getPlaybook.mockResolvedValue(wins(3));
    expect(await actionCenterLanding()).toBe('/dashboard/action-center/today');
  });

  it('reads the newest brand without a cookie, and opens Today with no brand', async () => {
    getPlaybook.mockResolvedValue(wins(0));
    await actionCenterLanding();
    expect(getPlaybook).toHaveBeenCalledWith('new');
    h.db!.tables.brands = [];
    expect(await actionCenterLanding()).toBe('/dashboard/action-center/today');
  });

  it('opens Today when a read fails', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    getPlaybook.mockRejectedValue(new Error('down'));
    expect(await actionCenterLanding()).toBe('/dashboard/action-center/today');
    getPlaybook.mockResolvedValue(null);
    expect(await actionCenterLanding()).toBe('/dashboard/action-center/today');
    h.db!.failures.brands = { message: 'down' };
    expect(await actionCenterLanding()).toBe('/dashboard/action-center/today');
    error.mockRestore();
  });
});
