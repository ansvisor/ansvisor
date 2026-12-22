import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const db = { org: null, admins: [], brand: null, aggs: [] };
const sendEmail = vi.fn(async () => true);
const claimed = new Set();

vi.mock('../config/supabase.js', () => ({
  default: {
    from: () => ({
      select: () => ({
        eq: () => ({ maybeSingle: async () => ({ data: db.org, error: null }) }),
      }),
    }),
  },
}));
vi.mock('./lifecycle-emails/reads.js', () => ({
  orgAdmins: async () => db.admins,
  primaryBrand: async () => db.brand,
  visibilityAggregates: async () => db.aggs.shift() ?? {},
}));
vi.mock('./pulse/audience.js', () => ({
  emailsOf: async (ids) => ids.map((id) => `${id}@x.test`),
}));
vi.mock('./notifications/sends.js', () => ({
  claimSend: async ({ userId, subject }) => {
    const key = `${userId}|${subject}`;
    if (claimed.has(key)) return false;
    claimed.add(key);
    return true;
  },
  markSent: async () => {},
}));
vi.mock('./i18n.js', async (importOriginal) => ({
  ...(await importOriginal()),
  uiLanguagesOf: async (ids) => new Map(ids.map((id) => [id, 'en'])),
}));
vi.mock('./email.js', () => ({ sendEmail }));

const {
  renderPlanStarts,
  renderTrialExtended,
  resultOf,
  resultSpans,
  sendTrialBillingEmail,
  subjectOf,
} = await import('./trial-extension-emails.js');

const text = (html) =>
  html
    .replace(/<[^>]+>/g, ' ')
    .replace(/&#39;/g, "'")
    .replace(/\s+/g, ' ');

beforeEach(() => {
  process.env.IS_CLOUD = 'true';
  process.env.RESEND_API_KEY = 're_test';
  process.env.RESEND_FROM_EMAIL = 'hello@x.test';
  process.env.PUBLIC_APP_URL = 'https://app.example.test';
  db.org = {
    id: 'org-1',
    subscription_ends_at: '2027-01-05T10:00:00Z',
    no_card_trial_started_at: '2026-12-22T10:00:00Z',
    no_card_trial_plan: 'growth',
    no_card_trial_extended_at: '2026-12-24T10:00:00Z',
  };
  db.admins = ['ana'];
  db.brand = { id: 'b1', name: 'Example Bakery' };
  db.aggs = [];
  claimed.clear();
  sendEmail.mockClear();
});

afterEach(() => {
  for (const key of ['IS_CLOUD', 'RESEND_API_KEY', 'RESEND_FROM_EMAIL', 'PUBLIC_APP_URL']) {
    delete process.env[key];
  }
});

describe('the trial extended e-mail', () => {
  it('says the new end, the limits, the charge and how to cancel', () => {
    const { subject, html } = renderTrialExtended({
      plan: 'Growth',
      endsAt: '2027-01-05T10:00:00Z',
      amount: '$249.00',
      prompts: 50,
      platforms: 5,
    });
    expect(subject).toBe('Your trial now runs until January 5');
    const body = text(html);
    expect(body).toContain('7 more days, on us');
    expect(body).toContain('up to 50 prompts on 5 platforms');
    expect(body).toContain('Growth starts on January 5 and your card is charged $249.00');
    expect(body).toContain('Cancel before January 5 in Settings › Billing');
    expect(html).toContain('https://app.example.test/dashboard/settings/billing');
    // A billing notice: no unsubscribe link.
    expect(body).not.toContain('Unsubscribe');
  });

  it('leaves the amount out when Stripe could not say it', () => {
    const { html } = renderTrialExtended({
      plan: 'Starter',
      endsAt: '2027-01-05T10:00:00Z',
      amount: null,
      prompts: 50,
      platforms: 2,
    });
    expect(text(html)).toContain('Starter starts on January 5 on your card.');
  });

  it('is written in the person’s language', () => {
    const { subject } = renderTrialExtended(
      { plan: 'Growth', endsAt: '2027-01-05T10:00:00Z', prompts: 50, platforms: 5 },
      'tr',
    );
    expect(subject).toContain('Ocak');
  });
});

describe('the plan starts e-mail', () => {
  it('names the amount, the card and a measured result', () => {
    const { subject, html } = renderPlanStarts({
      plan: 'Growth',
      endsAt: '2027-01-05T10:00:00Z',
      amount: '$249.00',
      last4: '4242',
      brand: 'Example Bakery',
      result: { mentions: 128, more: 18 },
    });
    expect(subject).toBe('Your Growth plan starts on January 5');
    const body = text(html);
    expect(body).toContain('Your 14-day trial ends in 3 days.');
    expect(body).toContain('$249.00 is charged to the card ending 4242');
    expect(body).toContain(
      'This week AI named Example Bakery in 128 answers, 18 more than in your first week.',
    );
    expect(body).toContain('Cancel before January 5');
  });

  it('leaves the result line out without one', () => {
    const { html } = renderPlanStarts({
      plan: 'Growth',
      endsAt: '2027-01-05T10:00:00Z',
      amount: null,
      last4: null,
      brand: 'Example Bakery',
      result: null,
    });
    const body = text(html);
    expect(body).toContain('Growth then starts on your card.');
    expect(body).not.toContain('This week');
    expect(body).not.toContain('See results');
  });
});

describe('the result line', () => {
  it('is measured only: answers naming the brand, and more only when there are', () => {
    expect(resultOf({ last: { mention_answers: 128 }, first: { mention_answers: 110 } })).toEqual({
      mentions: 128,
      more: 18,
    });
    expect(resultOf({ last: { mention_answers: 90 }, first: { mention_answers: 110 } })).toEqual({
      mentions: 90,
      more: null,
    });
    expect(resultOf({ last: { mention_answers: 0 }, first: {} })).toBeNull();
  });

  it('compares the last 7 days with the trial’s first 7', () => {
    const spans = resultSpans(new Date('2026-12-22T10:00:00Z'), new Date('2027-01-02T09:00:00Z'));
    expect(spans.first).toEqual({ from: '2026-12-22', to: '2026-12-28' });
    expect(spans.last).toEqual({ from: '2026-12-27', to: '2027-01-02' });
  });
});

describe('sendTrialBillingEmail', () => {
  it('sends each admin the e-mail once per trial end', async () => {
    db.admins = ['ana', 'cem'];
    expect(
      await sendTrialBillingEmail({ orgId: 'org-1', kind: 'extended', amount: '$249.00' }),
    ).toBe('sent');
    expect(sendEmail).toHaveBeenCalledTimes(2);
    // A retry of the same request sends nothing more.
    expect(await sendTrialBillingEmail({ orgId: 'org-1', kind: 'extended' })).toBe('skipped');
    expect(sendEmail).toHaveBeenCalledTimes(2);
    expect(subjectOf('extended', 'org-1', '2027-01-05T10:00:00Z')).toBe(
      'extended:org-1:2027-01-05',
    );
  });

  it('sends nothing for a trial that was not extended', async () => {
    db.org = { ...db.org, no_card_trial_extended_at: null };
    expect(await sendTrialBillingEmail({ orgId: 'org-1', kind: 'plan_starts' })).toBe(
      'not_extended',
    );
    expect(sendEmail).not.toHaveBeenCalled();
  });

  it('reads the result line for the reminder', async () => {
    db.aggs = [{ mention_answers: 30 }, { mention_answers: 12 }];
    await sendTrialBillingEmail({
      orgId: 'org-1',
      kind: 'plan_starts',
      amount: '$249.00',
      last4: '4242',
      now: new Date('2027-01-02T09:00:00Z'),
    });
    const [[message]] = sendEmail.mock.calls;
    expect(text(message.html)).toContain('in 30 answers, 18 more than in your first week');
  });

  it('sends nothing off the cloud or without Resend', async () => {
    delete process.env.RESEND_API_KEY;
    expect(await sendTrialBillingEmail({ orgId: 'org-1', kind: 'extended' })).toBe('skipped');
  });
});
