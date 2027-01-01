// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * The onboarding wizard reads whether the new Chat is on for the workspace
 * (CHAT_AGENTIC), so its dashboard preview shows Agent Center only where the
 * menu will; and whether Ads is on (ADS_ENABLED), for the same reason.
 */

const db = vi.hoisted(() => ({
  organizationId: null as string | null,
  onboarded: false,
  language: 'en' as string | null,
}));
vi.mock('next/headers', () => ({
  headers: async () => new Headers({ 'accept-language': 'tr-TR,tr;q=0.9' }),
}));
vi.mock('@/components/onboarding/language-step', () => ({ LanguageStep: () => null }));
vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({
    auth: { getUser: async () => ({ data: { user: { id: 'user-1' } } }) },
    from: () => ({
      select: () => ({
        eq: () => ({
          maybeSingle: async () => ({
            data: {
              organization_id: db.organizationId,
              onboarding_completed: db.onboarded,
              ui_language: db.language,
            },
            error: null,
          }),
        }),
      }),
    }),
  }),
}));

const { default: OnboardingWizardLayout } = await import('./layout');
const { ChatAgenticProvider } = await import('@/components/providers/chat-agentic-provider');
const { LanguageStep } = await import('@/components/onboarding/language-step');
const { AdsProvider } = await import('@/components/providers/ads-provider');

const adsOn = async () => {
  const tree = (await OnboardingWizardLayout({ children: null })) as {
    props: { children: { type: unknown; props: { enabled: boolean } } };
  };
  expect(tree.props.children.type).toBe(AdsProvider);
  return tree.props.children.props.enabled;
};

const chatOn = async () => {
  const tree = (await OnboardingWizardLayout({ children: null })) as {
    type: unknown;
    props: { enabled: boolean };
  };
  expect(tree.type).toBe(ChatAgenticProvider);
  return tree.props.enabled;
};

beforeEach(() => {
  db.organizationId = 'org-1';
  db.onboarded = false;
  db.language = 'en';
  vi.stubEnv('CHAT_AGENTIC', 'true');
});
afterEach(() => vi.unstubAllEnvs());

describe('OnboardingWizardLayout', () => {
  it('has the new Chat on where it is on for the workspace', async () => {
    expect(await chatOn()).toBe(true);
    vi.stubEnv('CHAT_AGENTIC_ORGS', 'org-2, org-1');
    expect(await chatOn()).toBe(true);
  });

  it('has it off with the flag off, or on only for other workspaces', async () => {
    vi.stubEnv('CHAT_AGENTIC_ORGS', 'org-2');
    expect(await chatOn()).toBe(false);
    vi.stubEnv('CHAT_AGENTIC_ORGS', '');
    vi.stubEnv('CHAT_AGENTIC', 'false');
    expect(await chatOn()).toBe(false);
  });

  it('before the workspace exists, has it on only where it is on for every workspace', async () => {
    db.organizationId = null;
    expect(await chatOn()).toBe(true);
    vi.stubEnv('CHAT_AGENTIC_ORGS', 'org-2');
    expect(await chatOn()).toBe(false);
  });

  it('has Ads on only with ADS_ENABLED "true", for every workspace or none', async () => {
    vi.stubEnv('ADS_ENABLED', undefined);
    expect(await adsOn()).toBe(false);
    vi.stubEnv('ADS_ENABLED', 'true');
    expect(await adsOn()).toBe(true);
    db.organizationId = null;
    expect(await adsOn()).toBe(true);
    vi.stubEnv('ADS_ENABLED', 'false');
    expect(await adsOn()).toBe(false);
  });

  it('has the customer simulation on only with SIMULATION_ENABLED "true"', async () => {
    const on = async () => {
      const tree = (await OnboardingWizardLayout({ children: null })) as {
        props: { children: { props: { children: { props: { simulation: boolean } } } } };
      };
      return tree.props.children.props.children.props.simulation;
    };
    vi.stubEnv('SIMULATION_ENABLED', undefined);
    expect(await on()).toBe(false);
    vi.stubEnv('SIMULATION_ENABLED', 'true');
    expect(await on()).toBe(true);
  });

  it('asks someone new for the language of their screens first, unless they chose one', async () => {
    const shown = async () =>
      (await OnboardingWizardLayout({ children: null })) as {
        type: unknown;
        props: { automatic?: string; options?: string[] };
      };
    db.language = null;
    const tree = await shown();
    expect(tree.type).toBe(LanguageStep);
    // Their browser's, picked already.
    expect(tree.props.automatic).toBe('tr');
    expect(tree.props.options).toHaveLength(13);

    db.language = 'tr';
    expect((await shown()).type).toBe(ChatAgenticProvider);
    // Someone using the app already keeps Automatic.
    db.language = null;
    db.onboarded = true;
    expect((await shown()).type).toBe(ChatAgenticProvider);
  });
});
