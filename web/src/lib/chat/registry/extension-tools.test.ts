// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  FAKE_EXTENSION_ID,
  fakeReadTool,
  fakeWriteTool,
} from '@/lib/extensions/testing/fake-extension';
import type { ServerExtension } from '@/lib/extensions/types';
import { DEFAULT_CHAT_SETTINGS, allowedTools, decideToolCall } from '../precedence';
import { planFactsFromOrgRow } from '../plan-facts';
import { isUntrustedRead, taintsRun } from '../untrusted';
import type { ChatTool } from './define-tool';
import { CHAT_TOOLS } from './tools';
import { asExtensionTool, chatToolFor, extensionToolRows, runChatTools } from './extension-tools';

/**
 * Extension rows in Chat: none unless an extension is on for the workspace;
 * a read is untrusted data, a change always asks, and nothing stands in for
 * one of Chat's own rows.
 */

const ORG = 'org-1';
const listed: ServerExtension[] = [
  { id: FAKE_EXTENSION_ID, chatTools: [fakeReadTool, fakeWriteTool] },
];
function on(orgs: string) {
  vi.stubEnv('EXTENSIONS_ENABLED', 'true');
  vi.stubEnv('EXTENSIONS_ORGS', orgs);
}
async function extensionChatToolsFor(org: string): Promise<ChatTool[]> {
  const { extensionChatTools } = await import('@/lib/extensions/server');
  return extensionChatTools(org, listed);
}
function extensionToolRowsFor(org: string) {
  return extensionToolRows(org, (listed[0].chatTools ?? []) as ChatTool[]);
}

// The rows import the server code they call; nothing here reaches the database.
vi.mock('@/lib/supabase/admin', () => ({ supabaseAdmin: {} }));

afterEach(() => vi.unstubAllEnvs());

describe('with no extension', () => {
  it("is Chat's own rows, the same list", () => {
    on('');
    expect(runChatTools(ORG)).toBe(CHAT_TOOLS);
    expect(runChatTools(ORG, [])).toBe(CHAT_TOOLS);
    expect(extensionToolRows(ORG)).toEqual([]);
    expect(chatToolFor('demo_write', ORG)).toBeUndefined();
    expect(chatToolFor('create_draft', ORG)).toBe(
      CHAT_TOOLS.find((t) => t.name === 'create_draft'),
    );
  });
});

describe('an extension on for a workspace', () => {
  it('adds its rows for that workspace only', async () => {
    on(ORG);
    const here = await extensionChatToolsFor(ORG);
    const elsewhere = await extensionChatToolsFor('org-2');
    expect(elsewhere).toEqual([]);
    expect(runChatTools('org-2', elsewhere)).toBe(CHAT_TOOLS);
    const rows = runChatTools(ORG, here);
    expect(rows.slice(0, CHAT_TOOLS.length)).toEqual(CHAT_TOOLS);
    expect(rows.slice(CHAT_TOOLS.length).map((t) => t.name)).toEqual(['demo_read', 'demo_write']);
    expect(chatToolFor('demo_write', ORG, here)?.name).toBe('demo_write');
    expect(chatToolFor('demo_write', 'org-2', elsewhere)).toBeUndefined();
  });

  it('reads as untrusted data that taints the run', () => {
    const read = asExtensionTool(fakeReadTool)!;
    expect(read).toBe(fakeReadTool);
    expect(isUntrustedRead(read.name)).toBe(true);
    expect(taintsRun(read.name)).toBe(true);
  });

  it('asks for every change with a card, in every mode, whatever the row declared', () => {
    const write = asExtensionTool(fakeWriteTool)!;
    expect(fakeWriteTool.defaultPolicy).toBe('always');
    expect(write).toMatchObject({ defaultPolicy: 'ask', maxPolicy: 'ask' });
    expect(write.flags.alwaysCard).toBe(true);
    vi.stubEnv('NEXT_PUBLIC_IS_CLOUD', 'true');
    const plan = planFactsFromOrgRow({ plan: 'growth', subscription_status: 'active' });
    for (const mode of ['ask_first', 'auto', 'full_auto'] as const) {
      const decision = decideToolCall(
        write,
        {
          organizationId: ORG,
          role: 'admin',
          plan,
          settings: { ...DEFAULT_CHAT_SETTINGS, toolPolicies: { [write.labelKey]: 'always' } },
          mode,
          surface: 'chat',
          // Ticked "Don't ask again" on it: a card all the same.
          autoChoices: new Set([write.labelKey]),
          brandAccess: 'all',
          injectionDetected: false,
        },
        { brandId: '11111111-1111-4111-8111-111111111111', brandIsDemo: false, tainted: false },
      );
      expect(decision.kind).toBe('ask');
    }
  });

  it("keeps its rows' role gates", () => {
    vi.stubEnv('NEXT_PUBLIC_IS_CLOUD', 'true');
    const plan = planFactsFromOrgRow({ plan: 'growth', subscription_status: 'active' });
    const ctx = (role: 'analyst' | 'manager') => ({
      organizationId: ORG,
      role,
      plan,
      settings: DEFAULT_CHAT_SETTINGS,
      mode: 'auto' as const,
      surface: 'chat' as const,
      autoChoices: new Set<string>(),
      brandAccess: 'all' as const,
      injectionDetected: false,
    });
    const rows = extensionToolRowsFor(ORG);
    const scope = { brandId: null, brandIsDemo: false };
    expect(allowedTools(rows, ctx('analyst'), scope).map((t) => t.name)).toEqual(['demo_read']);
    expect(allowedTools(rows, ctx('manager'), scope).map((t) => t.name)).toEqual([
      'demo_read',
      'demo_write',
    ]);
  });

  it("never takes a row that stands in for Chat's own, goes live or runs without a session", () => {
    const own = CHAT_TOOLS.find((t) => t.name === 'get_usage')!;
    expect(asExtensionTool({ ...fakeReadTool, name: own.name })).toBeNull();
    expect(asExtensionTool({ ...fakeReadTool, labelKey: own.labelKey })).toBeNull();
    // A trusted read's name, even one Chat doesn't list.
    expect(asExtensionTool({ ...fakeReadTool, name: 'get_signals_summary' })).toBeNull();
    expect(asExtensionTool({ ...fakeReadTool, name: 'Bad-Name' })).toBeNull();
    expect(
      asExtensionTool({ ...fakeWriteTool, class: 'execute', defaultPolicy: 'click' }),
    ).toBeNull();
    expect(asExtensionTool({ ...fakeWriteTool, sessionFree: true })).toBeNull();
    // The same name twice: the first only.
    expect(
      extensionToolRows(ORG, [fakeReadTool, { ...fakeReadTool, labelKey: 'other' }]).map(
        (t) => t.labelKey,
      ),
    ).toEqual(['demoRead']);
  });
});
