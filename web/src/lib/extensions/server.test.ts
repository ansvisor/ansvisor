// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest';
import registry from '@/extensions';
import serverRegistry from '@/extensions/server';
import { extensionAccessAllowed, extensionHref } from './access';
import {
  activeExtensionIds,
  extensionChatTools,
  extensionsAvailable,
  resolveExtensionPage,
  extensionMessagesFor,
} from './server';
import {
  FAKE_EXTENSION_ID,
  FAKE_MESSAGES,
  fakeRegistry,
  fakeServerExtension,
  fakeServerRegistry,
} from './testing/fake-extension';

afterEach(() => vi.unstubAllEnvs());

const admin = { plan: 'growth', role: 'admin' } as const;
const on = (orgs = '') => {
  vi.stubEnv('EXTENSIONS_ENABLED', 'true');
  vi.stubEnv('EXTENSIONS_ORGS', orgs);
};

describe('the public registry', () => {
  it('lists nothing, so nothing is on whatever the flags', () => {
    on();
    expect(registry).toEqual([]);
    expect(serverRegistry).toEqual([]);
    expect(extensionsAvailable()).toBe(false);
    expect(activeExtensionIds('org-1')).toEqual([]);
    expect(resolveExtensionPage([FAKE_EXTENSION_ID, 'home'], 'org-1', admin)).toBeNull();
    expect(extensionChatTools('org-1')).toEqual([]);
    expect(extensionMessagesFor(activeExtensionIds('org-1'))).toEqual({});
  });
});

describe('with an extension listed', () => {
  it('is on only with the flag on for the workspace', () => {
    expect(activeExtensionIds('org-1', fakeRegistry)).toEqual([]);
    expect(extensionsAvailable(fakeRegistry)).toBe(false);
    on('org-1');
    expect(extensionsAvailable(fakeRegistry)).toBe(true);
    expect(activeExtensionIds('org-1', fakeRegistry)).toEqual([FAKE_EXTENSION_ID]);
    expect(activeExtensionIds('org-2', fakeRegistry)).toEqual([]);
    vi.stubEnv('EXTENSIONS_IDS', 'other');
    expect(activeExtensionIds('org-1', fakeRegistry)).toEqual([]);
  });

  it('finds a page on the reserved route, with the rest of the address', () => {
    on();
    const found = resolveExtensionPage(
      [FAKE_EXTENSION_ID, 'home', 'a', 'b'],
      'org-1',
      admin,
      fakeRegistry,
      fakeServerRegistry,
    );
    expect(found?.page.path).toBe('home');
    expect(found?.rest).toEqual(['a', 'b']);
    expect(
      resolveExtensionPage(
        [FAKE_EXTENSION_ID, 'nope'],
        'org-1',
        admin,
        fakeRegistry,
        fakeServerRegistry,
      ),
    ).toBeNull();
    expect(
      resolveExtensionPage(['other', 'home'], 'org-1', admin, fakeRegistry, fakeServerRegistry),
    ).toBeNull();
    expect(resolveExtensionPage([], 'org-1', admin, fakeRegistry, fakeServerRegistry)).toBeNull();
  });

  it("keeps a page from a role it doesn't list", () => {
    on();
    const slug = [FAKE_EXTENSION_ID, 'admins'];
    expect(
      resolveExtensionPage(slug, 'org-1', admin, fakeRegistry, fakeServerRegistry),
    ).not.toBeNull();
    expect(
      resolveExtensionPage(
        slug,
        'org-1',
        { plan: 'growth', role: 'analyst' },
        fakeRegistry,
        fakeServerRegistry,
      ),
    ).toBeNull();
  });

  it('lists its Chat tools only where it is on', () => {
    expect(extensionChatTools('org-1', [fakeServerExtension])).toEqual([]);
    on('org-1');
    expect(extensionChatTools('org-1', [fakeServerExtension]).map((t) => t.name)).toEqual([
      'demo_read',
      'demo_write',
    ]);
    expect(extensionChatTools('org-2', [fakeServerExtension])).toEqual([]);
  });

  it('hands its strings only to a workspace it is on for', () => {
    on('org-1');
    const forOrg = (org: string) =>
      extensionMessagesFor(activeExtensionIds(org, fakeRegistry), fakeServerRegistry);
    expect(forOrg('org-1')).toEqual({ [FAKE_EXTENSION_ID]: FAKE_MESSAGES });
    const other = forOrg('org-2');
    expect(other).toEqual({});
    for (const text of Object.values(FAKE_MESSAGES)) {
      expect(JSON.stringify(other)).not.toContain(text);
    }
    vi.stubEnv('EXTENSIONS_IDS', 'something-else');
    expect(forOrg('org-1')).toEqual({});
  });
});

describe('extensionAccessAllowed', () => {
  it('checks the role, then the plan; self-hosted passes every plan', () => {
    const access = { minPlan: 'growth', roles: ['admin', 'manager'] } as const;
    expect(extensionAccessAllowed(access, { plan: 'growth', role: 'admin' })).toBe(true);
    expect(extensionAccessAllowed(access, { plan: 'enterprise', role: 'manager' })).toBe(true);
    expect(extensionAccessAllowed(access, { plan: 'starter', role: 'admin' })).toBe(false);
    expect(extensionAccessAllowed(access, { plan: 'growth', role: 'analyst' })).toBe(false);
    expect(extensionAccessAllowed(access, { plan: 'self_hosted', role: 'admin' })).toBe(true);
    expect(extensionAccessAllowed({}, { plan: 'starter', role: 'analyst' })).toBe(true);
  });

  it('builds addresses under the reserved route', () => {
    expect(extensionHref('a', 'home')).toBe('/dashboard/x/a/home');
    expect(extensionHref('a', '/')).toBe('/dashboard/x/a');
  });
});
