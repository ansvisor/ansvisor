import { describe, expect, it, vi } from 'vitest';

vi.mock('../lib/trial-extension-emails.js', () => ({
  TRIAL_EMAIL_KINDS: ['extended', 'plan_starts'],
  sendTrialBillingEmail: vi.fn(async () => 'sent'),
}));

const { trialEmailBody } = await import('./internal-trial-email.js');

describe('POST /api/internal/trial-email body', () => {
  const organizationId = '11111111-1111-4111-8111-111111111111';

  it('takes a workspace, a kind and what Stripe knows', () => {
    const parsed = trialEmailBody.safeParse({
      organizationId,
      kind: 'plan_starts',
      endsAt: '2027-01-05T10:00:00.000Z',
      amount: '$249.00',
      last4: '4242',
    });
    expect(parsed.success).toBe(true);
  });

  it('refuses another kind, a bad id or a card number that is not 4 digits', () => {
    expect(trialEmailBody.safeParse({ organizationId, kind: 'other' }).success).toBe(false);
    expect(trialEmailBody.safeParse({ organizationId: 'x', kind: 'extended' }).success).toBe(false);
    expect(
      trialEmailBody.safeParse({ organizationId, kind: 'extended', last4: '4242 4242' }).success,
    ).toBe(false);
  });
});
