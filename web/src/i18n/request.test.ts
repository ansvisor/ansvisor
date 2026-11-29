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
vi.mock('next/headers', () => ({
  cookies: async () => ({ get: () => undefined }),
  headers: async () => ({ get: () => 'en' }),
}));
vi.mock('next-intl/server', () => ({ getRequestConfig: (fn: unknown) => fn }));
vi.mock('@/lib/i18n/preview', () => ({ canPreviewLocales: async () => false }));

const { default: requestConfig } = (await import('./request')) as unknown as {
  default: () => Promise<{ messages: Record<string, unknown> }>;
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
