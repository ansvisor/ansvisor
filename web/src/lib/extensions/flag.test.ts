import { afterEach, describe, expect, it, vi } from 'vitest';
import { extensionEnabled, extensionsEnabled, extensionsOn } from './flag';

afterEach(() => vi.unstubAllEnvs());

describe('extensionsEnabled', () => {
  it('is off unless EXTENSIONS_ENABLED is "true"', () => {
    vi.stubEnv('EXTENSIONS_ENABLED', '');
    expect(extensionsOn()).toBe(false);
    expect(extensionsEnabled('org-1')).toBe(false);
    vi.stubEnv('EXTENSIONS_ENABLED', 'yes');
    expect(extensionsEnabled('org-1')).toBe(false);
  });

  it('is on for every workspace with no EXTENSIONS_ORGS', () => {
    vi.stubEnv('EXTENSIONS_ENABLED', 'true');
    vi.stubEnv('EXTENSIONS_ORGS', ' ');
    expect(extensionsEnabled('org-1')).toBe(true);
    expect(extensionsEnabled(null)).toBe(true);
  });

  it('narrows to the listed workspaces, trimmed and case-blind', () => {
    vi.stubEnv('EXTENSIONS_ENABLED', 'true');
    vi.stubEnv('EXTENSIONS_ORGS', ' ORG-1 , org-2,');
    expect(extensionsEnabled('org-1')).toBe(true);
    expect(extensionsEnabled(' Org-2 ')).toBe(true);
    expect(extensionsEnabled('org-3')).toBe(false);
    expect(extensionsEnabled(null)).toBe(false);
    expect(extensionsOn()).toBe(true);
  });
});

describe('extensionEnabled', () => {
  it('needs the workspace flag', () => {
    vi.stubEnv('EXTENSIONS_ENABLED', 'true');
    vi.stubEnv('EXTENSIONS_ORGS', 'org-1');
    expect(extensionEnabled('a', 'org-1')).toBe(true);
    expect(extensionEnabled('a', 'org-2')).toBe(false);
  });

  it('narrows to EXTENSIONS_IDS when set', () => {
    vi.stubEnv('EXTENSIONS_ENABLED', 'true');
    vi.stubEnv('EXTENSIONS_IDS', 'a, B');
    expect(extensionEnabled('a', 'org-1')).toBe(true);
    expect(extensionEnabled('b', 'org-1')).toBe(true);
    expect(extensionEnabled('c', 'org-1')).toBe(false);
  });
});
