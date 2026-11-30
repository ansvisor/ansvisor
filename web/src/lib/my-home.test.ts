import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * readMyHome: the person's home by their menu and whether their workspace
 * has answers yet (config/home.ts homeFor).
 */

const menu = vi.hoisted(() => ({ hidden: [] as string[] }));
const getMyMenu = vi.hoisted(() => vi.fn(async () => menu));
vi.mock('@/lib/actions/menu-access', () => ({ getMyMenu }));

const results = vi.hoisted(() => ({
  rows: [] as { id: string }[],
  error: null as { message: string } | null,
  brands: [{ id: 'b1' }, { id: 'b2' }] as { id: string }[],
  reads: 0,
  brandIds: null as string[] | null,
}));
vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({
    from: (table: string) => {
      if (table === 'brands') {
        return { select: async () => ({ data: results.brands, error: null }) };
      }
      expect(table).toBe('prompt_results');
      return {
        select: () => ({
          in: (column: string, ids: string[]) => {
            expect(column).toBe('brand_id');
            results.brandIds = ids;
            return {
              limit: async (n: number) => {
                expect(n).toBe(1);
                results.reads += 1;
                return { data: results.rows, error: results.error };
              },
            };
          },
        }),
      };
    },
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
  results.rows = [];
  results.error = null;
  results.reads = 0;
  results.brands = [{ id: 'b1' }, { id: 'b2' }];
  results.brandIds = null;
  openIn.read = null;
  openIn.reads = 0;
});

describe('readMyHome', () => {
  it('opens Brand Visibility’s Overview once the workspace has an answer', async () => {
    results.rows = [{ id: 'r1' }];
    expect(await readMyHome()).toBe('/dashboard/insights');
    // Read by the person's brands: the brand index, never a scan of every answer.
    expect(results.brandIds).toEqual(['b1', 'b2']);
  });

  it('opens Tracked Prompts for a workspace with no brand, without reading answers', async () => {
    results.brands = [];
    expect(await readMyHome()).toBe('/dashboard/prompts/tracked');
    expect(results.reads).toBe(0);
  });

  it('opens Tracked Prompts before the first answer, or when the read fails', async () => {
    expect(await readMyHome()).toBe('/dashboard/prompts/tracked');
    results.rows = [{ id: 'r1' }];
    results.error = { message: 'timeout' };
    expect(await readMyHome()).toBe('/dashboard/prompts/tracked');
  });

  it('opens Tracked Prompts for a first run under way, without reading answers', async () => {
    results.rows = [{ id: 'r1' }];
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
    results.rows = [{ id: 'r1' }];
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
    results.rows = [{ id: 'r1' }];
    openIn.read = { openIn: 'chat', lastMode: null };
    expect(await readMyHome({ start: true })).toBe('/dashboard/chat');
    openIn.read = { openIn: 'last', lastMode: 'chat' };
    expect(await readMyHome({ start: true })).toBe('/dashboard/chat');
  });

  it('opens the home for Workspace, Last used in the Workspace or before any, as before', async () => {
    results.rows = [{ id: 'r1' }];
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
