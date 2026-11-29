// @vitest-environment node
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * The reserved route for extension pages: not found with nothing listed or
 * the flag off, and an extension's page, for the right viewer, with it on.
 */

const registry = vi.hoisted(() => ({ list: [] as unknown[], server: [] as unknown[] }));
const getUser = vi.fn();
const profile = vi.fn();
const org = vi.fn();

vi.mock('@/extensions', () => ({
  get default() {
    return registry.list;
  },
}));
vi.mock('@/extensions/server', () => ({
  get default() {
    return registry.server;
  },
}));
vi.mock('next/navigation', () => ({
  notFound: () => {
    throw new Error('NEXT_NOT_FOUND');
  },
}));
vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({
    auth: { getUser },
    from: (table: string) => ({
      select: () => ({
        eq: () => ({ single: async () => (table === 'profiles' ? profile() : org()) }),
      }),
    }),
  }),
}));

const { default: ExtensionPageRoute } = await import('./page');
const { fakeRegistry, fakeServerRegistry } =
  await import('@/lib/extensions/testing/fake-extension');

const open = async (slug: string[]) =>
  renderToStaticMarkup(await ExtensionPageRoute({ params: Promise.resolve({ slug }) }));

beforeEach(() => {
  registry.list = [];
  registry.server = [];
  vi.stubEnv('EXTENSIONS_ENABLED', 'true');
  vi.stubEnv('EXTENSIONS_ORGS', 'org-1');
  vi.stubEnv('NEXT_PUBLIC_IS_CLOUD', 'true');
  getUser.mockReset().mockResolvedValue({ data: { user: { id: 'u1' } } });
  profile.mockReset().mockReturnValue({ data: { organization_id: 'org-1', role: 'manager' } });
  org.mockReset().mockReturnValue({ data: { plan: 'growth' } });
});
afterEach(() => vi.unstubAllEnvs());

describe('/dashboard/x/[...slug]', () => {
  it('is not found with the public, empty registry, before anything is read', async () => {
    await expect(open(['demo-ext', 'home'])).rejects.toThrow('NEXT_NOT_FOUND');
    expect(getUser).not.toHaveBeenCalled();
  });

  it("renders a listed extension's page, with the rest of the address", async () => {
    registry.list = [...fakeRegistry];
    registry.server = [...fakeServerRegistry];
    const html = await open(['demo-ext', 'home', 'a', 'b']);
    expect(html).toContain('Demo page a/b');
  });

  it('is not found with the flag off, for another workspace, or a page that is not there', async () => {
    registry.list = [...fakeRegistry];
    registry.server = [...fakeServerRegistry];
    vi.stubEnv('EXTENSIONS_ENABLED', '');
    await expect(open(['demo-ext', 'home'])).rejects.toThrow('NEXT_NOT_FOUND');
    vi.stubEnv('EXTENSIONS_ENABLED', 'true');
    profile.mockReturnValue({ data: { organization_id: 'org-2', role: 'admin' } });
    await expect(open(['demo-ext', 'home'])).rejects.toThrow('NEXT_NOT_FOUND');
    profile.mockReturnValue({ data: { organization_id: 'org-1', role: 'admin' } });
    await expect(open(['demo-ext', 'missing'])).rejects.toThrow('NEXT_NOT_FOUND');
  });

  it("is not found for a role the page doesn't list", async () => {
    registry.list = [...fakeRegistry];
    registry.server = [...fakeServerRegistry];
    await expect(open(['demo-ext', 'admins'])).rejects.toThrow('NEXT_NOT_FOUND');
    profile.mockReturnValue({ data: { organization_id: 'org-1', role: 'admin' } });
    expect(await open(['demo-ext', 'admins'])).toContain('Demo admins page');
  });
});
