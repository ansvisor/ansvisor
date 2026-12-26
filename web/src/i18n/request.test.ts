// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest';

/**
 * The message bundle every page gets carries no extension's strings, even
 * with an extension listed and on: those reach only a workspace the
 * extension is on for, through the dashboard layout (ExtensionsProvider).
 */

vi.mock('@/extensions', async () => ({
  default: (await import('@/lib/extensions/testing/fake-extension')).fakeRegistry,
}));
vi.mock('@/extensions/server', async () => ({
  default: (await import('@/lib/extensions/testing/fake-extension')).fakeServerRegistry,
}));
const asked = vi.hoisted(() => ({ toolLocale: null as string | null }));
vi.mock('next/headers', () => ({
  cookies: async () => ({ get: () => undefined }),
  headers: async () => ({
    get: (name: string) => (name === 'x-ansvisor-tool-locale' ? asked.toolLocale : 'en'),
  }),
}));
vi.mock('next-intl/server', () => ({ getRequestConfig: (fn: unknown) => fn }));
vi.mock('@/lib/i18n/preview', () => ({ canPreviewLocales: async () => false }));

const { default: requestConfig } = (await import('./request')) as unknown as {
  default: () => Promise<{ locale: string; messages: Record<string, unknown> }>;
};
const { FAKE_MESSAGES } = await import('@/lib/extensions/testing/fake-extension');

afterEach(() => vi.unstubAllEnvs());

describe('the request message bundle', () => {
  it("has none of a listed extension's strings, for a workspace not on its allowlist", async () => {
    vi.stubEnv('EXTENSIONS_ENABLED', 'true');
    vi.stubEnv('EXTENSIONS_ORGS', 'org-allowed');
    const { messages } = await requestConfig();
    expect(messages.extensions).toBeUndefined();
    const bundle = JSON.stringify(messages);
    for (const text of Object.values(FAKE_MESSAGES)) expect(bundle).not.toContain(text);
  });
});

it("answers in a free tool's language when the address names one, else as ever", async () => {
  asked.toolLocale = 'tr';
  expect((await requestConfig()).locale).toBe('tr');
  asked.toolLocale = 'nonsense';
  expect((await requestConfig()).locale).toBe('en');
  asked.toolLocale = null;
  expect((await requestConfig()).locale).toBe('en');
});
