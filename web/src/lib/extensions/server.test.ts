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
  withExtensionMessages,
} from './server';
import {
  FAKE_EXTENSION_ID,
  FAKE_MESSAGES,
  fakeRegistry,
  fakeServerExtension,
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
    const messages = { a: 'b' };
    expect(withExtensionMessages(messages)).toBe(messages);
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
    );
    expect(found?.page.path).toBe('home');
    expect(found?.rest).toEqual(['a', 'b']);
    expect(
      resolveExtensionPage([FAKE_EXTENSION_ID, 'nope'], 'org-1', admin, fakeRegistry),
    ).toBeNull();
    expect(resolveExtensionPage(['other', 'home'], 'org-1', admin, fakeRegistry)).toBeNull();
    expect(resolveExtensionPage([], 'org-1', admin, fakeRegistry)).toBeNull();
  });

  it("keeps a page from a role it doesn't list", () => {
    on();
    const slug = [FAKE_EXTENSION_ID, 'admins'];
    expect(resolveExtensionPage(slug, 'org-1', admin, fakeRegistry)).not.toBeNull();
    expect(
      resolveExtensionPage(slug, 'org-1', { plan: 'growth', role: 'analyst' }, fakeRegistry),
    ).toBeNull();
  });

  it('lists its Chat tools only where it is on', () => {
    expect(extensionChatTools('org-1', [fakeServerExtension])).toEqual([]);
    on('org-1');
    expect(extensionChatTools('org-1', [fakeServerExtension]).map((t) => t.name)).toEqual([
      'demo_tool',
    ]);
    expect(extensionChatTools('org-2', [fakeServerExtension])).toEqual([]);
  });

  it('merges its strings under extensions.<id> while the flag is on', () => {
    const messages = { a: 'b' };
    expect(withExtensionMessages(messages, fakeRegistry)).toBe(messages);
    on('org-1');
    expect(withExtensionMessages(messages, fakeRegistry)).toEqual({
      a: 'b',
      extensions: { [FAKE_EXTENSION_ID]: FAKE_MESSAGES },
    });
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
