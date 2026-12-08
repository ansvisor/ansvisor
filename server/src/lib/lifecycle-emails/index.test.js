import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../config/supabase.js', () => ({ default: { from: () => ({}) } }));
const db = vi.hoisted(() => ({
  orgs: [],
  brand: null,
  suggestions: [],
  zones: new Map(),
  visibility: {},
}));
const claims = vi.hoisted(() => ({ rows: [], sent: [] }));
vi.mock('./reads.js', () => ({
  trialingOrgs: async () => db.orgs,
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
  LIFECYCLE_MAILS,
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
  it('sends the day-2 ideas once, from day 2, to who has Trial tips on', async () => {
    expect(await sendLifecycleEmails(at(1))).toBe(0);
    expect(await sendLifecycleEmails(at(2))).toBe(1);
    expect(sendEmail).toHaveBeenCalledTimes(1);
    const [message] = sendEmail.mock.calls[0];
    expect(message.to).toEqual(['ana@example.test']);
    expect(message.subject).toBe('Your 100 AI prompt ideas are ready');
    expect(message.headers['List-Unsubscribe']).toMatch(
      /^<.+\/dashboard\/settings\?tab=notifications>$/,
    );
    expect(claims.sent).toEqual([
      { kind: TRIAL_TIPS_KIND, userId: 'ana', subject: 'day2_ideas:o1' },
    ]);
    // Already sent: never again.
    expect(await sendLifecycleEmails(at(2, '11:05'))).toBe(0);
    expect(await sendLifecycleEmails(at(3))).toBe(0);
    expect(sendEmail).toHaveBeenCalledTimes(1);
  });

  it('sends the day-3 competitor mail a day after the ideas, once a competitor is ahead', async () => {
    claims.now = at(2).toISOString();
    expect(await sendLifecycleEmails(at(2))).toBe(1);
    // Day 3, but the brand leads: nothing yet.
    db.visibility = { answers: 60, mention_answers: 40, by_competitor: [] };
    claims.now = at(3).toISOString();
    expect(await sendLifecycleEmails(at(3))).toBe(0);
    db.visibility = {
      answers: 60,
      mention_answers: 12,
      by_competitor: [{ competitor_id: 'c1', name: 'Rival Bakery', mention_answers: 30 }],
    };
    expect(await sendLifecycleEmails(at(3, '11:05'))).toBe(1);
    expect(sendEmail.mock.calls[1][0].subject).toBe('Rival Bakery is ahead of you in AI answers');
    expect(claims.sent.map((send) => send.subject)).toEqual([
      'day2_ideas:o1',
      'day3_competitor:o1',
    ]);
    expect(await sendLifecycleEmails(at(4))).toBe(0);
  });

  it('sends the day-5 Ask Chat tip from day 5, once, while Chat is on for the workspace', async () => {
    claims.now = at(4).toISOString();
    expect(await sendLifecycleEmails(at(4))).toBe(1);
    expect(claims.sent.map((send) => send.subject)).toEqual(['day2_ideas:o1']);
    // Chat off for the workspace: it waits.
    claims.now = at(5).toISOString();
    expect(await sendLifecycleEmails(at(5))).toBe(0);
    process.env.CHAT_AGENTIC = 'true';
    expect(await sendLifecycleEmails(at(5, '11:05'))).toBe(1);
    expect(sendEmail.mock.calls[1][0].subject).toBe('Ask Ansvisor anything, on any page');
    expect(claims.sent.map((send) => send.subject)).toEqual(['day2_ideas:o1', 'day5_ask_chat:o1']);
    expect(await sendLifecycleEmails(at(6))).toBe(0);
    expect(sendEmail).toHaveBeenCalledTimes(2);
  });

  it('sends the day-3 mail while the day-2 list is still waiting', async () => {
    db.suggestions = db.suggestions.slice(0, 10);
    db.visibility = {
      answers: 60,
      mention_answers: 12,
      by_competitor: [{ competitor_id: 'c1', name: 'Rival Bakery', mention_answers: 30 }],
    };
    claims.now = at(3).toISOString();
    expect(await sendLifecycleEmails(at(3))).toBe(1);
    expect(claims.sent.map((send) => send.subject)).toEqual(['day3_competitor:o1']);
    // The ideas list arrives an hour later: not the same day.
    db.suggestions = Array.from({ length: 100 }, (_, i) => suggestion(i));
    expect(await sendLifecycleEmails(at(3, '11:05'))).toBe(0);
  });

  it('sends nobody whose Trial tips are off', async () => {
    audience.map = new Map([['bo', 'off']]);
    expect(await sendLifecycleEmails(at(2))).toBe(0);
    expect(sendEmail).not.toHaveBeenCalled();
  });

  it('waits for the list, tries again next sweep, and gives up after day 4', async () => {
    db.suggestions = db.suggestions.slice(0, 10);
    expect(await sendLifecycleEmails(at(2))).toBe(0);
    expect(claims.rows).toEqual([]);
    db.suggestions = Array.from({ length: 100 }, (_, i) => suggestion(i));
    expect(await sendLifecycleEmails(at(2, '11:05'))).toBe(1);

    claims.rows = [];
    expect(await sendLifecycleEmails(at(4))).toBe(1);
    claims.rows = [];
    expect(await sendLifecycleEmails(at(5))).toBe(0);
  });

  it('sends in each person’s own daytime', async () => {
    // Day 2 at 03:05 UTC: night in UTC, 12:05 in Tokyo.
    expect(await sendLifecycleEmails(at(3, '03:05'))).toBe(0);
    db.zones = new Map([['ana', 'Asia/Tokyo']]);
    expect(await sendLifecycleEmails(at(3, '03:05'))).toBe(1);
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

  it('lists the mails in day order: day-2 ideas, day-3 competitor, day-5 Ask Chat', () => {
    expect(LIFECYCLE_MAILS.map((mail) => mail.key)).toEqual([
      'day2_ideas',
      'day3_competitor',
      'day5_ask_chat',
    ]);
    for (let i = 1; i < LIFECYCLE_MAILS.length; i += 1) {
      expect(LIFECYCLE_MAILS[i - 1].firstDay).toBeLessThan(LIFECYCLE_MAILS[i].firstDay);
      expect(LIFECYCLE_MAILS[i - 1].lastDay).toBeLessThan(LIFECYCLE_MAILS[i].lastDay);
    }
  });
});
