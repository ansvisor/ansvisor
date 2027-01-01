import { isValidElement, type ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Onboarding on Ansvisor Cloud once a member has finished it: a workspace
 * whose plan ended opens the dashboard read-only instead of the wizard (where
 * the brand could be set up again); only an admin of a new account that never
 * subscribed keeps the plan step.
 */

let profile: Record<string, unknown> | null;
let org: Record<string, unknown> | null;

vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({
    auth: { getUser: async () => ({ data: { user: { id: 'u1', email: 'cal@acme.test' } } }) },
    from: (table: string) => {
      const query = {
        select: () => query,
        eq: () => query,
        order: () => query,
        limit: () => query,
        single: async () => ({ data: table === 'profiles' ? profile : org }),
        maybeSingle: async () => ({ data: table === 'profiles' ? profile : null }),
      };
      return query;
    },
  }),
}));

const redirect = vi.fn((url: string) => {
  throw new Error(`NEXT_REDIRECT ${url}`);
});
vi.mock('next/navigation', () => ({ redirect: (url: string) => redirect(url) }));
vi.mock('@/components/providers/auth-provider', () => ({ AuthProvider: () => null }));
vi.mock('@/components/onboarding/onboarding-corner', () => ({
  OnboardingCorner: () => null,
}));
// Once per account, in the background: its own tests.
const sendSignupEventOnce = vi.fn();
vi.mock('@/lib/signup-event', () => ({
  sendSignupEventOnce: (u: unknown) => sendSignupEventOnce(u),
  signupAttributionFrom: () => ({ adClick: null, gaClientId: null }),
}));
vi.mock('@/components/analytics/ga4-events', () => ({ Ga4Events: () => null }));
// The sign-up's attribution is read from the request's cookies: none here.
vi.mock('next/headers', () => ({ cookies: async () => ({ get: () => undefined }) }));

// A pending invitation to the person's address: its token, or none.
let invitationToken: string | null;
const pendingInvitationToken = vi.fn<(email: string | null | undefined) => Promise<string | null>>(
  async () => invitationToken,
);
vi.mock('@/lib/pending-invitation', () => ({
  pendingInvitationToken: (email: string | null | undefined) => pendingInvitationToken(email),
}));

const { default: OnboardingLayout } = await import('./layout');

/** The wizard drawn (true), or the address the layout redirected to. */
async function open(): Promise<true | string> {
  try {
    const tree: ReactNode = await OnboardingLayout({ children: <p>Wizard</p> });
    expect(isValidElement(tree)).toBe(true);
    return true;
  } catch (err) {
    const match = /^NEXT_REDIRECT (.+)$/.exec((err as Error).message);
    if (match) return match[1];
    throw err;
  }
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv('NEXT_PUBLIC_IS_CLOUD', 'true');
  profile = { organization_id: 'org1', onboarding_completed: true, role: 'admin' };
  invitationToken = null;
  org = { subscription_status: 'canceled', stripe_subscription_id: 'sub_1' };
});

describe('the onboarding layout', () => {
  it('sends someone invited, who has not finished onboarding, to the invitation', async () => {
    profile = { organization_id: 'own-org', onboarding_completed: false, role: 'admin' };
    org = { subscription_status: null, stripe_subscription_id: null };
    invitationToken = 'tok123';
    expect(await open()).toBe('/invite/tok123');
    expect(pendingInvitationToken).toHaveBeenCalledWith('cal@acme.test');
  });

  it('sends someone removed from a workspace, then invited to another, to the invitation', async () => {
    invitationToken = 'tok123';
    // Onboarding stays finished from the workspace they were in: with none now...
    profile = { organization_id: null, onboarding_completed: true, role: 'admin' };
    expect(await open()).toBe('/invite/tok123');
    // ...or one of their own that never had a plan.
    profile = { organization_id: 'own-org', onboarding_completed: true, role: 'admin' };
    org = { subscription_status: null, stripe_subscription_id: null };
    expect(await open()).toBe('/invite/tok123');
  });

  it('leaves a member who finished onboarding alone, invited or not', async () => {
    org = { subscription_status: 'active', stripe_subscription_id: 'sub_1' };
    invitationToken = 'tok123';
    expect(await open()).toBe(true);
    expect(pendingInvitationToken).not.toHaveBeenCalled();
  });

  it('sends a member whose plan ended to the read-only dashboard', async () => {
    profile = { ...profile, role: 'analyst' };
    expect(await open()).toBe('/dashboard');
  });

  it('sends an admin whose plan ended to the dashboard too, where Billing has the plans', async () => {
    expect(await open()).toBe('/dashboard');
  });

  it('keeps the plan step for an admin of a new account that never subscribed', async () => {
    org = { subscription_status: 'incomplete', stripe_subscription_id: null };
    expect(await open()).toBe(true);
  });

  it('lets a new member who has not finished onboarding through', async () => {
    profile = { organization_id: null, onboarding_completed: false, role: 'admin' };
    expect(await open()).toBe(true);
  });

  it.each(['past_due', 'unpaid', 'canceled', 'incomplete_expired', 'incomplete'])(
    'sends someone whose onboarding is not finished to the read-only dashboard once a plan is %s after a subscription',
    async (status) => {
      // A trial started from the choice, then canceled or unpaid before setup's Finish.
      profile = { ...profile, onboarding_completed: false };
      org = { subscription_status: status, stripe_subscription_id: 'sub_1' };
      expect(await open()).toBe('/dashboard');
    },
  );

  it('lets someone whose onboarding is not finished through with a plan on, or never subscribed', async () => {
    profile = { ...profile, onboarding_completed: false };
    org = { subscription_status: 'trialing', stripe_subscription_id: 'sub_1' };
    expect(await open()).toBe(true);
    org = { subscription_status: 'incomplete', stripe_subscription_id: null };
    expect(await open()).toBe(true);
    // An organization that couldn't be read decides nothing.
    org = null;
    expect(await open()).toBe(true);
  });

  it('never sends anyone on a self-hosted install', async () => {
    vi.stubEnv('NEXT_PUBLIC_IS_CLOUD', 'false');
    profile = { ...profile, onboarding_completed: false };
    expect(await open()).toBe(true);
  });

  it("hands the signed-in account to the sign-up event, for a new account's first page", async () => {
    profile = { organization_id: null, onboarding_completed: false, role: 'admin' };
    expect(await open()).toBe(true);
    expect(sendSignupEventOnce).toHaveBeenCalledWith({ id: 'u1', email: 'cal@acme.test' });
  });

  it('hands it over before a redirect too: Next runs after() work once that response closes', async () => {
    expect(await open()).toBe('/dashboard');
    expect(sendSignupEventOnce).toHaveBeenCalledWith({ id: 'u1', email: 'cal@acme.test' });
  });
});
