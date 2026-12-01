import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * readMyHome: the person's home by their menu and whether their workspace
 * has answers yet (config/home.ts homeFor).
 */

const menu = vi.hoisted(() => ({ hidden: [] as string[] }));
const getMyMenu = vi.hoisted(() => vi.fn(async () => menu));
vi.mock('@/lib/actions/menu-access', () => ({ getMyMenu }));

// The brands the person's client reads, newest first, and the brands with answers.
const results = vi.hoisted(() => ({
  answered: new Set<string>(),
  error: null as { message: string } | null,
  brands: [{ id: 'b1' }, { id: 'b2' }] as {
    id: string;
    is_demo?: boolean;
    demo_hidden_at?: string | null;
  }[],
  reads: 0,
  brandId: null as string | null,
}));
vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({
    from: (table: string) => {
      if (table === 'brands') {
        return {
          select: () => ({
            order: async (column: string, { ascending }: { ascending: boolean }) => {
              expect([column, ascending]).toEqual(['created_at', false]);
              return { data: results.brands, error: null };
            },
          }),
        };
      }
      expect(table).toBe('prompt_results');
      return {
        select: () => ({
          eq: (column: string, id: string) => {
            expect(column).toBe('brand_id');
            results.brandId = id;
            return {
              limit: async (n: number) => {
                expect(n).toBe(1);
                results.reads += 1;
                return {
                  data: results.answered.has(id) ? [{ id: 'r1' }] : [],
                  error: results.error,
                };
              },
            };
          },
        }),
      };
    },
  }),
}));

// The brand on screen, as the dashboard's BrandLoader hands it to the server.
const cookie = vi.hoisted(() => ({ brand: null as string | null }));
vi.mock('next/headers', () => ({
  cookies: async () => ({
    get: (name: string) =>
      name === 'ansvisor_active_brand' && cookie.brand ? { value: cookie.brand } : undefined,
  }),
}));

// Open Ansvisor in (00572): the person's choice, null while the new Chat is off.
const openIn = vi.hoisted(() => ({
  read: null as {
    openIn: 'chat' | 'workspace' | 'last';
    lastMode: 'chat' | 'workspace' | null;
  } | null,
  reads: 0,
}));
vi.mock('@/lib/chat/open-in-prefs', () => ({
  readMyOpenIn: async () => {
    openIn.reads += 1;
    return openIn.read;
  },
}));

const { readMyHome } = await import('./my-home');

beforeEach(() => {
  getMyMenu.mockReset().mockImplementation(async () => menu);
  menu.hidden = [];
  results.answered = new Set();
  results.error = null;
  results.reads = 0;
  results.brands = [{ id: 'b1' }, { id: 'b2' }];
  results.brandId = null;
  cookie.brand = null;
  openIn.read = null;
  openIn.reads = 0;
});

describe('readMyHome', () => {
  it('opens Brand Visibility’s Overview once the brand on screen has an answer', async () => {
    results.answered = new Set(['b2']);
    cookie.brand = 'b2';
    expect(await readMyHome()).toBe('/dashboard/insights');
    // Read by the brand's id: the brand index, never a scan of every answer.
    expect(results.brandId).toBe('b2');
  });

  it('opens Tracked Prompts for a new brand in a workspace with answers', async () => {
    // b2 has answers; b1, the brand just added and on screen, has none yet.
    results.answered = new Set(['b2']);
    cookie.brand = 'b1';
    expect(await readMyHome()).toBe('/dashboard/prompts/tracked');
    expect(results.brandId).toBe('b1');
  });

  it('reads the brand the dashboard opens with when the cookie names none of theirs', async () => {
    results.answered = new Set(['b2']);
    // No cookie: the newest brand, as the dashboard opens without a choice.
    expect(await readMyHome()).toBe('/dashboard/prompts/tracked');
    expect(results.brandId).toBe('b1');
    // Another workspace's brand, or one deleted: the same.
    cookie.brand = 'other-workspace';
    expect(await readMyHome()).toBe('/dashboard/prompts/tracked');
    expect(results.brandId).toBe('b1');
  });

  it('leaves a hidden demo brand out, as the dashboard does', async () => {
    results.brands = [{ id: 'demo', is_demo: true, demo_hidden_at: '2026-11-01' }, { id: 'b1' }];
    results.answered = new Set(['demo', 'b1']);
    cookie.brand = 'demo';
    expect(await readMyHome()).toBe('/dashboard/insights');
    expect(results.brandId).toBe('b1');
  });

  it('opens Tracked Prompts for a workspace with no brand, without reading answers', async () => {
    results.brands = [];
    expect(await readMyHome()).toBe('/dashboard/prompts/tracked');
    expect(results.reads).toBe(0);
  });

  it('opens Tracked Prompts before the first answer, or when the read fails', async () => {
    expect(await readMyHome()).toBe('/dashboard/prompts/tracked');
    results.answered = new Set(['b1']);
    results.error = { message: 'timeout' };
    expect(await readMyHome()).toBe('/dashboard/prompts/tracked');
  });

  it('opens Tracked Prompts for a first run under way, without reading answers', async () => {
    results.answered = new Set(['b1']);
    expect(await readMyHome({ firstRun: true })).toBe('/dashboard/prompts/tracked');
    expect(results.reads).toBe(0);
  });

  it('is Action Center › Today with Prompts off the menu and no answers yet', async () => {
    menu.hidden = ['prompts', 'content'];
    expect(await readMyHome()).toBe('/dashboard/action-center/today');
  });

  it('is the default home when there is no menu to read', async () => {
    getMyMenu.mockRejectedValue(new Error('No organization'));
    expect(await readMyHome()).toBe('/dashboard/prompts/tracked');
  });

  it('never opens a page off the person’s menu', async () => {
    results.answered = new Set(['b1']);
    menu.hidden = ['insights'];
    expect(await readMyHome()).toBe('/dashboard/prompts/tracked');
    menu.hidden = ['insights', 'prompts'];
    expect(await readMyHome()).toBe('/dashboard/action-center/today');
  });
});

/**
 * A sign-in with no page asked for (?start=): with the new Chat on, where the
 * person chose in Settings › Appearance › Open Ansvisor in.
 */
describe('readMyHome at a sign-in’s landing', () => {
  it('opens Chat Home for Chat, and for Last used when Chat was last', async () => {
    results.answered = new Set(['b1']);
    openIn.read = { openIn: 'chat', lastMode: null };
    expect(await readMyHome({ start: true })).toBe('/dashboard/chat');
    openIn.read = { openIn: 'last', lastMode: 'chat' };
    expect(await readMyHome({ start: true })).toBe('/dashboard/chat');
  });

  it('opens the home for Workspace, Last used in the Workspace or before any, as before', async () => {
    results.answered = new Set(['b1']);
    openIn.read = { openIn: 'workspace', lastMode: 'chat' };
    expect(await readMyHome({ start: true })).toBe('/dashboard/insights');
    openIn.read = { openIn: 'last', lastMode: 'workspace' };
    expect(await readMyHome({ start: true })).toBe('/dashboard/insights');
    openIn.read = { openIn: 'last', lastMode: null };
    expect(await readMyHome({ start: true })).toBe('/dashboard/insights');
  });

  it('opens the home while the new Chat is off, or Chat is off their menu', async () => {
    openIn.read = null;
    expect(await readMyHome({ start: true })).toBe('/dashboard/prompts/tracked');
    openIn.read = { openIn: 'chat', lastMode: null };
    menu.hidden = ['agent'];
    expect(await readMyHome({ start: true })).toBe('/dashboard/prompts/tracked');
  });

  it('reads no choice without a landing, nor for a first run under way', async () => {
    openIn.read = { openIn: 'chat', lastMode: null };
    expect(await readMyHome()).toBe('/dashboard/prompts/tracked');
    expect(await readMyHome({ firstRun: true, start: true })).toBe('/dashboard/prompts/tracked');
    expect(openIn.reads).toBe(0);
  });
});
