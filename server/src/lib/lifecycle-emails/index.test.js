import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../config/supabase.js', () => ({ default: { from: () => ({}) } }));
const db = vi.hoisted(() => ({
  orgs: [],
  brand: null,
  suggestions: [],
  zones: new Map(),
  visibility: {},
  ended: [],
  admins: [],
}));
const claims = vi.hoisted(() => ({ rows: [], sent: [] }));
vi.mock('./reads.js', () => ({
  trialingOrgs: async () => db.orgs,
  endedOrgs: async (statuses, since) =>
    db.ended.filter(
      (org) =>
        statuses.includes(org.subscription_status) &&
        Date.parse(org.subscription_ends_at) >= since.getTime(),
    ),
  orgAdmins: async () => db.admins,
  promptCount: async () => 0,
  chatsStarted: async () => 0,
  aiVisits: async () => null,
  answersWithoutBrand: async () => [],
  promptTexts: async () => new Map(),
  primaryBrand: async () => db.brand,
  newSuggestions: async () => db.suggestions,
  visibilityAggregates: async (_brandId, _days, platform) =>
    platform ? { answers: 0 } : db.visibility,
  topOpenAction: async () => null,
  sendsOf: async (kind, ids) =>
    claims.rows.filter((row) => row.kind === kind && ids.includes(row.user_id)),
  timeZonesOf: async (ids) => new Map(ids.map((id) => [id, db.zones.get(id) ?? null])),
}));
const audience = vi.hoisted(() => ({ map: new Map() }));
vi.mock('../notifications/choices.js', async (importOriginal) => ({
  ...(await importOriginal()),
  brandAudience: async () => audience.map,
}));
vi.mock('../notifications/sends.js', async (importOriginal) => ({
  ...(await importOriginal()),
  claimSend: async ({ kind, userId, subject }) => {
    if (claims.rows.some((r) => r.kind === kind && r.user_id === userId && r.subject === subject))
      return false;
    claims.rows.push({ kind, user_id: userId, subject, created_at: claims.now });
    return true;
  },
  markSent: async (send) => void claims.sent.push(send),
}));
vi.mock('../pulse/audience.js', () => ({
  emailsOf: async (ids) => ids.map((id) => `${id}@example.test`),
}));
vi.mock('../i18n.js', async (importOriginal) => ({
  ...(await importOriginal()),
  uiLanguagesOf: async (ids) => new Map(ids.map((id) => [id, 'en'])),
}));
const sendEmail = vi.hoisted(() => vi.fn(async () => true));
vi.mock('../email.js', () => ({ sendEmail }));

const {
  AUDIENCES,
  CARD_TRIAL_START_SLACK_DAYS,
  LIFECYCLE_MAILS,
  audienceOf,
  endedDay,
  endedUnpaid,
  extraTrialDays,
  ONE_A_DAY_MS,
  TRIAL_TIPS_KIND,
  dueMail,
  sendLifecycleEmails,
  subjectOf,
  trialDay,
  trialStartOf,
} = await import('./index.js');

const DAY = 24 * 60 * 60 * 1000;
const START = Date.parse('2026-12-01T08:00:00Z');
/** `time` UTC on 2026-12-(1+n): the trial's day n from 08:00, day n-1 before. */
const at = (n, time = '10:05') =>
  new Date(Date.parse(`2026-12-${String(1 + n).padStart(2, '0')}T${time}:00Z`));
const noCardOrg = { id: 'o1', no_card_trial_started_at: new Date(START).toISOString() };
const suggestion = (i) => ({
  id: `s${i}`,
  suggested_text: `Question ${i} about running a small bakery`,
  est_volume: i * 10,
  topic_name: 'Baking',
});

beforeEach(() => {
  process.env.IS_CLOUD = 'true';
  process.env.RESEND_API_KEY = 'test';
  process.env.RESEND_FROM_EMAIL = 'hello@example.test';
  db.orgs = [noCardOrg];
  db.brand = { id: 'b1', name: 'Example Bakery' };
  db.suggestions = Array.from({ length: 100 }, (_, i) => suggestion(i));
  db.zones = new Map();
  db.visibility = {};
  db.ended = [];
  db.admins = [];
  audience.map = new Map([
    ['ana', 'on'],
    ['bo', 'off'],
  ]);
  claims.rows = [];
  claims.sent = [];
  claims.now = new Date().toISOString();
  sendEmail.mockClear();
});

afterEach(() => {
  delete process.env.IS_CLOUD;
  delete process.env.RESEND_API_KEY;
  delete process.env.RESEND_FROM_EMAIL;
  delete process.env.CHAT_AGENTIC;
});

describe('the trial day', () => {
  it('starts from a no-card trial’s start, else 7 days before the trial ends', () => {
    expect(trialStartOf(noCardOrg)?.getTime()).toBe(START);
    expect(
      trialStartOf({ subscription_ends_at: new Date(START + 7 * DAY).toISOString() })?.getTime(),
    ).toBe(START);
    expect(trialStartOf({})).toBeNull();
    expect(trialDay(noCardOrg, new Date(START + DAY - 1))).toBe(0);
    expect(trialDay(noCardOrg, new Date(START + 2 * DAY))).toBe(2);
    expect(trialDay({}, new Date())).toBeNull();
  });
});

describe('the trial e-mails sweep', () => {
  const rival = {
    answers: 60,
    mention_answers: 12,
    by_competitor: [{ competitor_id: 'c1', name: 'Rival Bakery', mention_answers: 30 }],
  };

  it('sends one day-3 mail, the competitor and the ideas together, to who has Trial tips on', async () => {
    db.visibility = rival;
    // Nothing on day 2 any more (owner, 2026-12-17: fewer mails in the first week).
    expect(await sendLifecycleEmails(at(2))).toBe(0);
    expect(await sendLifecycleEmails(at(3))).toBe(1);
    expect(sendEmail).toHaveBeenCalledTimes(1);
    const [message] = sendEmail.mock.calls[0];
    expect(message.to).toEqual(['ana@example.test']);
    expect(message.subject).toBe('Rival Bakery is ahead of you in AI answers');
    // Both halves, and its links say which e-mail brought the visit.
    expect(message.html).toContain('Rival Bakery');
    expect(message.html).toContain('Question 99 about running a small bakery');
    expect(message.html).toContain(
      'utm_campaign=day3_first_look&amp;utm_content=prompts-suggestions',
    );
    expect(message.headers['List-Unsubscribe']).toMatch(
      /^<.+\/dashboard\/settings\?tab=notifications>$/,
    );
    expect(claims.sent).toEqual([
      { kind: TRIAL_TIPS_KIND, userId: 'ana', subject: 'day3_first_look:o1' },
    ]);
    // Already sent: never again.
    expect(await sendLifecycleEmails(at(3, '11:05'))).toBe(0);
    expect(await sendLifecycleEmails(at(4))).toBe(0);
    expect(sendEmail).toHaveBeenCalledTimes(1);
  });

  it('sends only the ideas when the brand leads, only the competitor when the list waits', async () => {
    db.visibility = { answers: 60, mention_answers: 40, by_competitor: [] };
    expect(await sendLifecycleEmails(at(3))).toBe(1);
    expect(sendEmail.mock.calls[0][0].subject).toBe('Your 100 AI prompt ideas are ready');

    claims.rows = [];
    db.visibility = rival;
    db.suggestions = db.suggestions.slice(0, 10);
    expect(await sendLifecycleEmails(at(3, '11:05'))).toBe(1);
    const { html } = sendEmail.mock.calls[1][0];
    expect(html).toContain('Rival Bakery');
    expect(html).not.toContain('Question');
  });

  it('waits while neither half is ready, and gives up after day 5', async () => {
    db.visibility = { answers: 60, mention_answers: 40, by_competitor: [] };
    db.suggestions = db.suggestions.slice(0, 10);
    expect(await sendLifecycleEmails(at(3))).toBe(0);
    expect(claims.rows).toEqual([]);
    db.visibility = rival;
    expect(await sendLifecycleEmails(at(5))).toBe(1);
    claims.rows = [];
    expect(await sendLifecycleEmails(at(6))).toBe(0);
  });

  it('skips the day-3 mail for whoever had the old competitor mail', async () => {
    db.visibility = rival;
    claims.rows = [
      {
        kind: TRIAL_TIPS_KIND,
        user_id: 'ana',
        subject: 'day3_competitor:o1',
        created_at: at(1).toISOString(),
      },
    ];
    expect(await sendLifecycleEmails(at(3))).toBe(0);
    expect(sendEmail).not.toHaveBeenCalled();
  });

  it('sends the Ask Chat tip on day 6, once, while Chat is on for the workspace', async () => {
    db.visibility = rival;
    claims.now = at(3).toISOString();
    expect(await sendLifecycleEmails(at(3))).toBe(1);
    // Day 5: not yet (moved to day 6, after "Your trial ends").
    process.env.CHAT_AGENTIC = 'true';
    claims.now = at(5).toISOString();
    expect(await sendLifecycleEmails(at(5))).toBe(0);
    // Chat off for the workspace: it waits.
    delete process.env.CHAT_AGENTIC;
    claims.now = at(6).toISOString();
    expect(await sendLifecycleEmails(at(6))).toBe(0);
    process.env.CHAT_AGENTIC = 'true';
    expect(await sendLifecycleEmails(at(6, '11:05'))).toBe(1);
    expect(sendEmail.mock.calls[1][0].subject).toBe('Ask Ansvisor anything, on any page');
    expect(claims.sent.map((send) => send.subject)).toEqual([
      'day3_first_look:o1',
      'day5_ask_chat:o1',
    ]);
    expect(await sendLifecycleEmails(at(7))).toBe(0);
    expect(sendEmail).toHaveBeenCalledTimes(2);
  });

  it('sends in each person’s own daytime', async () => {
    // Day 3 at 03:05 UTC: night in UTC, 12:05 in Tokyo.
    expect(await sendLifecycleEmails(at(4, '03:05'))).toBe(0);
    db.zones = new Map([['ana', 'Asia/Tokyo']]);
    expect(await sendLifecycleEmails(at(4, '03:05'))).toBe(1);
  });

  it('sends nobody whose Trial tips are off', async () => {
    audience.map = new Map([['bo', 'off']]);
    expect(await sendLifecycleEmails(at(2))).toBe(0);
    expect(sendEmail).not.toHaveBeenCalled();
  });

  it('only in the cloud, with e-mail set up, and only with a brand', async () => {
    process.env.IS_CLOUD = 'false';
    expect(await sendLifecycleEmails(at(2))).toBe(0);
    process.env.IS_CLOUD = 'true';
    delete process.env.RESEND_API_KEY;
    expect(await sendLifecycleEmails(at(2))).toBe(0);
    process.env.RESEND_API_KEY = 'test';
    db.brand = null;
    expect(await sendLifecycleEmails(at(2))).toBe(0);
    expect(sendEmail).not.toHaveBeenCalled();
  });
});

describe('which mail is due', () => {
  const first = { key: 'first', firstDay: 2, lastDay: 4 };
  const second = { key: 'second', firstDay: 3, lastDay: 5 };
  const mails = [first, second];
  const now = new Date(START + 3 * DAY);
  const sent = (mail, user, ago) => ({
    user_id: user,
    subject: subjectOf(mail, 'o1'),
    created_at: new Date(now.getTime() - ago).toISOString(),
  });

  it('takes the first mail of the day not everyone has had', () => {
    const base = { orgId: 'o1', day: 3, recipients: ['ana', 'bo'], now, mails };
    expect(dueMail({ ...base, sends: [] })).toBe(first);
    expect(dueMail({ ...base, sends: [sent(first, 'ana', DAY)] })).toBe(first);
    expect(dueMail({ ...base, sends: [sent(first, 'ana', DAY), sent(first, 'bo', DAY)] })).toBe(
      second,
    );
    expect(dueMail({ ...base, day: 6, sends: [] })).toBeNull();
    expect(dueMail({ ...base, recipients: [], sends: [] })).toBeNull();
  });

  it('never sends a workspace a second mail within a day', () => {
    const base = { orgId: 'o1', day: 3, recipients: ['ana'], now, mails };
    const sends = [sent(first, 'ana', ONE_A_DAY_MS - 60_000)];
    expect(dueMail({ ...base, sends })).toBeNull();
    expect(dueMail({ ...base, sends: [sent(first, 'ana', ONE_A_DAY_MS + 60_000)] })).toBe(second);
  });

  it('lists the mails in day order: day-3 first look, day-6 Ask Chat, day-8 offer', () => {
    expect(LIFECYCLE_MAILS.map((mail) => mail.key)).toEqual([
      'day3_first_look',
      'day5_ask_chat',
      'day8_offer',
    ]);
    expect(LIFECYCLE_MAILS.map(audienceOf)).toEqual([
      AUDIENCES.trialing,
      AUDIENCES.trialing,
      AUDIENCES.endedUnpaid,
    ]);
    for (let i = 1; i < LIFECYCLE_MAILS.length; i += 1) {
      expect(LIFECYCLE_MAILS[i - 1].firstDay).toBeLessThan(LIFECYCLE_MAILS[i].firstDay);
      expect(LIFECYCLE_MAILS[i - 1].lastDay).toBeLessThan(LIFECYCLE_MAILS[i].lastDay);
    }
  });
});

describe('a trial that ended unpaid', () => {
  const trialEnd = new Date(START + 7 * DAY).toISOString();
  const noCardEnded = {
    ...noCardOrg,
    subscription_status: 'canceled',
    subscription_ends_at: trialEnd,
  };
  const cardEnded = {
    id: 'o2',
    subscription_status: 'canceled',
    subscription_ends_at: trialEnd,
    created_at: new Date(START - 2 * DAY).toISOString(),
  };

  it('is a subscription that ended with its trial, never paid', () => {
    expect(endedUnpaid(noCardEnded)).toBe(true);
    expect(endedUnpaid(cardEnded)).toBe(true);
    expect(endedUnpaid({ ...cardEnded, subscription_status: 'incomplete_expired' })).toBe(true);
    // Still in the trial, paid, or a payment being retried.
    for (const status of ['trialing', 'active', 'past_due', 'unpaid']) {
      expect(endedUnpaid({ ...noCardEnded, subscription_status: status }), status).toBe(false);
    }
    // Paid a month before it ended: its last period ends a month after the trial.
    const paidMonth = new Date(START + 38 * DAY).toISOString();
    expect(endedUnpaid({ ...noCardEnded, subscription_ends_at: paidMonth })).toBe(false);
    // A card trial dated by a paid month's end: far from when the workspace was made.
    expect(endedUnpaid({ ...cardEnded, subscription_ends_at: paidMonth })).toBe(false);
    expect(
      endedUnpaid({
        ...cardEnded,
        created_at: new Date(START - (CARD_TRIAL_START_SLACK_DAYS + 1) * DAY).toISOString(),
      }),
    ).toBe(false);
    expect(endedUnpaid({ ...cardEnded, created_at: null })).toBe(false);
    expect(endedUnpaid({ ...noCardEnded, subscription_ends_at: null })).toBe(false);
  });

  it('counts a trial a card extended (00655) as ended unpaid, from its own end', () => {
    const extendedAt = new Date(START + 2 * DAY).toISOString();
    const extendedEnded = {
      ...noCardEnded,
      no_card_trial_extended_at: extendedAt,
      subscription_ends_at: new Date(START + 14 * DAY).toISOString(),
    };
    expect(extraTrialDays(extendedEnded)).toBe(7);
    expect(extraTrialDays(noCardEnded)).toBe(0);
    // Canceled before the charge: never paid.
    expect(endedUnpaid(extendedEnded)).toBe(true);
    // Without the extension the same end would read as a paid month.
    expect(endedUnpaid({ ...extendedEnded, no_card_trial_extended_at: null })).toBe(false);
    // Day 15 of the trial is the day after its end, as day 8 is for a 7-day one.
    const now = new Date(START + 15 * DAY + 2 * 60 * 60 * 1000);
    expect(endedDay(extendedEnded, now)).toBe(8);
    expect(endedDay(noCardEnded, now)).toBe(15);
  });

  it('gets the day-8 offer on days 8 to 10, once, from the admins only', async () => {
    db.orgs = [];
    db.ended = [noCardEnded];
    db.admins = ['ana'];
    audience.map = new Map([
      ['ana', 'on'],
      ['cem', 'on'],
    ]);
    // Day 7: the trial has only just ended.
    expect(await sendLifecycleEmails(at(7))).toBe(0);
    claims.now = at(8).toISOString();
    expect(await sendLifecycleEmails(at(8))).toBe(1);
    const [message] = sendEmail.mock.calls[0];
    expect(message.to).toEqual(['ana@example.test']);
    expect(message.subject).toBe('Your free trial has ended. Your next chapter awaits your move');
    expect(claims.sent).toEqual([
      { kind: TRIAL_TIPS_KIND, userId: 'ana', subject: 'day8_offer:o1' },
    ]);
    expect(await sendLifecycleEmails(at(9))).toBe(0);
    expect(sendEmail).toHaveBeenCalledTimes(1);
  });

  it('waits for an admin’s daytime up to day 10, then gives up', async () => {
    db.orgs = [];
    db.ended = [noCardEnded];
    db.admins = ['ana'];
    expect(await sendLifecycleEmails(at(10))).toBe(1);
    claims.rows = [];
    expect(await sendLifecycleEmails(at(11))).toBe(0);
  });

  it('never goes to an admin with Trial tips off, or to a workspace without admins on', async () => {
    db.orgs = [];
    db.ended = [noCardEnded];
    db.admins = ['bo'];
    expect(await sendLifecycleEmails(at(8))).toBe(0);
    db.admins = [];
    expect(await sendLifecycleEmails(at(8))).toBe(0);
    expect(sendEmail).not.toHaveBeenCalled();
  });

  it('never goes to a workspace still trialing, or one that ever paid', async () => {
    db.admins = ['ana'];
    // Trialing past its end (the webhook not there yet): no offer, no trial mail.
    db.orgs = [noCardOrg];
    expect(await sendLifecycleEmails(at(8))).toBe(0);
    db.orgs = [];
    db.ended = [
      { ...noCardEnded, subscription_ends_at: new Date(START + 38 * DAY).toISOString() },
      { ...noCardEnded, id: 'o3', subscription_status: 'active' },
    ];
    expect(await sendLifecycleEmails(at(8))).toBe(0);
    // Its "day 8" by the paid month's end: still none.
    expect(await sendLifecycleEmails(new Date(START + 39 * DAY + 2 * 60 * 60 * 1000))).toBe(0);
    expect(sendEmail).not.toHaveBeenCalled();
  });

  it('leaves the trial mails to trialing workspaces', async () => {
    // An ended trial on day 3 to 6 (canceled early) gets none of them.
    db.orgs = [];
    db.ended = [noCardEnded];
    db.admins = ['ana'];
    expect(await sendLifecycleEmails(at(3))).toBe(0);
    // A trialing workspace still gets its day-3 mail.
    db.orgs = [noCardOrg];
    expect(await sendLifecycleEmails(at(3, '11:05'))).toBe(1);
    expect(claims.sent.map((send) => send.subject)).toEqual(['day3_first_look:o1']);
  });
});
