import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Daily Pulse's and the AI Traffic digest's recipients (brand access, spec
 * §5.4): an Admin's or Manager's list, less the members who can't see the
 * brand (an address that is no member's stays), else the members who can
 * see it — every member while everyone has All brands. Read before the
 * pulse is claimed, so a failed read leaves the day to the catch-up sweep.
 */

const emails = { u1: 'ana@acme.test', u2: 'bo@acme.test', u3: 'Cem@Acme.test' };
const db = vi.hoisted(() => ({
  lookups: [],
  tables: [],
  inserts: [],
  updates: [],
  // pulse_settings' row, and people's own choices (notification_preferences, 00554).
  settings: null,
  prefs: [],
  windows: [],
  // The brand's earlier pulses, and who got "Your first results are ready"
  // lately (profiles.first_results_emailed_at, 00385).
  pulses: 0,
  welcomed: [],
  welcomedError: null,
  since: [],
}));
vi.mock('../../config/supabase.js', () => ({
  default: {
    from: (table) => {
      db.tables.push(table);
      const chain = {
        select: () => chain,
        eq: () => chain,
        gte: (column, value) => (
          column === 'first_results_emailed_at' && db.since.push(value),
          chain
        ),
        limit: () => chain,
        insert: (row) => (db.inserts.push([table, row]), chain),
        update: (patch) => (db.updates.push([table, patch]), chain),
        single: async () =>
          table === 'brands'
            ? {
                data: { id: 'b1', name: 'Acme', organization_id: 'org-1', is_active: true },
                error: null,
              }
            : table === 'organizations'
              ? { data: { subscription_status: 'active' }, error: null }
              : { data: { id: 'pulse-1' }, error: null },
        maybeSingle: async () => ({
          data: table === 'pulse_settings' ? db.settings : null,
          error: null,
        }),
        then: (resolve) =>
          resolve(
            table === 'profiles'
              ? { data: db.welcomed, error: db.welcomedError }
              : {
                  data: table === 'notification_preferences' ? db.prefs : [],
                  count: table === 'sent_pulses' ? db.pulses : 0,
                  error: null,
                },
          ),
      };
      return chain;
    },
    auth: {
      admin: {
        getUserById: async (id) => (db.lookups.push(id), { data: { user: { email: emails[id] } } }),
      },
    },
  },
}));
const asked = vi.hoisted(() => ({
  calls: [],
  readers: new Map(),
  outsiders: [],
  error: null,
}));
vi.mock('../access.js', () => ({
  brandReaders: async (...args) => {
    asked.calls.push(['readers', ...args]);
    if (asked.error) throw asked.error;
    return asked.readers;
  },
  brandOutsiders: async (...args) => {
    asked.calls.push(['outsiders', ...args]);
    if (asked.error) throw asked.error;
    return asked.outsiders;
  },
}));
vi.mock('../../config/plans.js', () => ({
  isCloud: () => true,
  isSubscriptionActive: () => true,
  isSubscriptionPaid: () => true,
}));
const logger = vi.hoisted(() => ({ info: vi.fn(), warn: vi.fn(), error: vi.fn() }));
vi.mock('../logger.js', () => ({ logger, default: logger }));
const hooks = vi.hoisted(() => ({ calls: 0 }));
vi.mock('../webhook-dispatch.js', () => ({
  dispatchBrandWebhook: async () => (hooks.calls++, { sent: 1 }),
}));
vi.mock('./metrics.js', () => ({
  computePulseMetrics: async (_brandId, { windowDays }) => ({
    windowDays: db.windows.push(windowDays) && windowDays,
    kpis: { totalResults: 12 },
    highlights: [],
    warnings: [],
    degradedPlatforms: [],
  }),
}));
const sent = vi.hoisted(() => ({ to: [] }));
vi.mock('./email.js', () => ({
  renderPulseEmail: () => ({ subject: 'Pulse', html: '<p>Pulse</p>' }),
  sendPulseEmail: async ({ to }) => (sent.to.push(to), true),
}));

// The Slack leg (#2139): lib/slack/deliver.js decides and posts; here, what it is asked.
const slack = vi.hoisted(() => ({
  calls: [],
  answer: { status: 'skipped', reason: 'not_connected' },
}));
vi.mock('../slack/deliver.js', () => ({
  deliverToSlack: async (input) => (slack.calls.push(input), slack.answer),
}));

const { generatePulseForBrand, resolveRecipients } = await import('./engine.js');
const { carriedOverChoices, emailsOf, forgetEmails, outsideAddresses, teamChoices } =
  await import('./audience.js');

beforeEach(() => {
  forgetEmails();
  asked.calls = [];
  asked.readers = new Map([
    ['u1', new Set(['b1'])],
    ['u2', new Set(['b1'])],
  ]);
  asked.outsiders = [];
  asked.error = null;
  db.lookups = [];
  db.tables = [];
  db.inserts = [];
  db.updates = [];
  db.settings = null;
  db.prefs = [];
  db.windows = [];
  db.pulses = 0;
  db.welcomed = [];
  db.welcomedError = null;
  db.since = [];
  hooks.calls = 0;
  sent.to = [];
  slack.calls = [];
  slack.answer = { status: 'skipped', reason: 'not_connected' };
  logger.error.mockClear();
});

describe('resolveRecipients', () => {
  it('sends to the members who can see the brand', async () => {
    expect(await resolveRecipients('org-1', {}, 'b1')).toEqual(['ana@acme.test', 'bo@acme.test']);
    expect(asked.calls).toEqual([['readers', 'org-1', ['b1']]]);
    // Someone who can't see it isn't among them.
    asked.readers = new Map([['u2', new Set(['b1'])]]);
    expect(await resolveRecipients('org-1', null, 'b1')).toEqual(['bo@acme.test']);
  });

  it('keeps a set list as it is while everyone has All brands', async () => {
    const list = ['ana@acme.test', 'team@acme.test'];
    expect(await resolveRecipients('org-1', { recipients: list }, 'b1')).toEqual(list);
    expect(asked.calls).toEqual([['outsiders', 'org-1', 'b1']]);
    // Nobody's e-mail is looked up for it.
    expect(db.lookups).toEqual([]);
  });

  it('drops a member who can’t see the brand from a set list, whatever its case', async () => {
    asked.outsiders = ['u1', 'u3'];
    const list = ['ANA@acme.test', ' cem@acme.test', 'bo@acme.test', 'client@partner.test'];
    // A member who can still see it, and an address that is no member's, stay.
    expect(await resolveRecipients('org-1', { recipients: list }, 'b1')).toEqual([
      'bo@acme.test',
      'client@partner.test',
    ]);
    expect(db.lookups).toEqual(['u1', 'u3']);
  });
});

describe('generatePulseForBrand', () => {
  it('mails the brand’s readers who chose it Daily, and no teammate who never saved (#3817)', async () => {
    db.settings = { frequency: 'daily', recipients: null };
    expect(await generatePulseForBrand('b1')).toMatchObject({ generated: true, emailSent: false });
    expect(sent.to).toEqual([]);
    db.prefs = [
      { user_id: 'u1', brand_id: null, frequency: 'daily' },
      { user_id: 'u2', brand_id: null, frequency: 'daily' },
    ];
    expect(await generatePulseForBrand('b1')).toMatchObject({ generated: true, emailSent: true });
    expect(sent.to).toEqual([['ana@acme.test', 'bo@acme.test']]);
  });

  it('leaves the team to the weekly e-mail under When notable, the default', async () => {
    expect(await generatePulseForBrand('b1')).toMatchObject({ generated: true, emailSent: false });
    expect(sent.to).toEqual([]);
    // The webhook still goes at the brand's own frequency.
    expect(hooks.calls).toBe(1);
  });

  it('claims nothing when the recipients can’t be read, so the catch-up sweep sends it', async () => {
    asked.error = new Error('503 Service Unavailable');
    expect(await generatePulseForBrand('b1')).toEqual({ error: true });
    // No sent_pulses claim, no webhook, no mail.
    expect(db.inserts).toEqual([]);
    expect(sent.to).toEqual([]);
    expect(logger.error).toHaveBeenCalledOnce();
  });

  it("posts the Pulse to the brand's Slack channel once a day, and records it when it went", async () => {
    expect(await generatePulseForBrand('b1')).toMatchObject({ generated: true, slackSent: false });
    expect(slack.calls).toHaveLength(1);
    const [call] = slack.calls;
    expect(call).toMatchObject({
      brand: { id: 'b1', name: 'Acme', organization_id: 'org-1' },
      kind: 'pulse',
      dedupeKey: `pulse:${new Date().toISOString().slice(0, 10)}`,
    });
    // Worded only when it goes: the deliverer calls it once its checks pass.
    expect(typeof call.message).toBe('function');
    // Not sent: sent_pulses says nothing of Slack.
    expect(db.updates.filter(([, patch]) => 'slack_sent' in patch)).toEqual([]);

    slack.answer = { status: 'sent', ts: '1.2' };
    expect(await generatePulseForBrand('b1')).toMatchObject({ generated: true, slackSent: true });
    expect(db.updates).toContainEqual(['sent_pulses', { slack_sent: true }]);
  });
});

describe("people's own choices (00554)", () => {
  const MONDAY = new Date('2026-11-16T09:00:00Z');
  const TUESDAY = new Date('2026-11-17T09:00:00Z');
  const pref = (user_id, frequency, brand_id = null) => ({ user_id, brand_id, frequency });

  afterEach(() => vi.useRealTimers());

  it("mails only the brand's outside recipients while nobody has saved (#3817)", async () => {
    db.settings = { frequency: 'daily', recipients: ['ana@acme.test', 'client@partner.test'] };
    expect(await generatePulseForBrand('b1')).toMatchObject({ generated: true, emailSent: true });
    // Ana is on the list but never saved: her e-mails start off.
    expect(sent.to).toEqual([['client@partner.test']]);
    expect(db.tables).toContain('notification_preferences');
  });

  it("leaves out a teammate who turned it off, and keeps the brand's list for the rest", async () => {
    db.settings = { frequency: 'daily', recipients: null };
    db.prefs = [pref('u1', 'off'), pref('u2', 'daily')];
    expect(await generatePulseForBrand('b1')).toMatchObject({ generated: true, emailSent: true });
    expect(sent.to).toEqual([['bo@acme.test']]);

    // On a set list too: their address no longer speaks for them.
    sent.to = [];
    db.prefs = [pref('u1', 'off')];
    db.settings = { frequency: 'notable', recipients: ['ana@acme.test', 'client@partner.test'] };
    await generatePulseForBrand('b1');
    expect(sent.to).toEqual([['client@partner.test']]);
  });

  it("sends it to a teammate who picked it while the brand's own is off, without webhook or Slack", async () => {
    db.settings = { frequency: 'off', recipients: null };
    db.prefs = [pref('u2', 'daily')];
    expect(await generatePulseForBrand('b1')).toMatchObject({
      generated: true,
      emailSent: true,
      webhooksSent: 0,
      slackSent: false,
    });
    expect(sent.to).toEqual([['bo@acme.test']]);
    expect(hooks.calls).toBe(0);
    expect(slack.calls).toEqual([]);
    expect(db.inserts[0][1]).toMatchObject({ frequency: 'daily' });
  });

  it('sends nothing, and reads no recipients, while the brand and everyone are off', async () => {
    db.settings = { frequency: 'off', recipients: null };
    db.prefs = [pref('u1', 'off'), pref('u2', 'off')];
    expect(await generatePulseForBrand('b1')).toEqual({ skipped: 'off' });
    expect(db.inserts).toEqual([]);
    expect(sent.to).toEqual([]);
  });

  it("takes a brand's own row over All my brands", async () => {
    db.settings = { frequency: 'daily', recipients: null };
    db.prefs = [pref('u1', 'off'), pref('u1', 'daily', 'b1'), pref('u2', 'daily', 'other')];
    await generatePulseForBrand('b1');
    // Bo saved, but only for another brand: the brand's list no longer speaks
    // for him, and he chose nothing here.
    expect(sent.to).toEqual([['ana@acme.test']]);
  });

  it('leaves a Weekly pick to the weekly e-mail, on Mondays too', async () => {
    db.settings = { frequency: 'daily', recipients: null };
    db.prefs = [pref('u1', 'weekly'), pref('u2', 'daily')];
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(TUESDAY);
    await generatePulseForBrand('b1');
    expect(sent.to).toEqual([['bo@acme.test']]);
    expect(db.windows).toEqual([1]);

    sent.to = [];
    db.windows = [];
    vi.setSystemTime(MONDAY);
    await generatePulseForBrand('b1');
    // No 7-day pulse of its own: Ana reads it in the weekly e-mail.
    expect(sent.to).toEqual([['bo@acme.test']]);
    expect(db.windows).toEqual([1]);
  });

  it("keeps a Weekly brand's Pulse for its outside recipients only", async () => {
    db.settings = { frequency: 'weekly', recipients: ['ana@acme.test', 'client@partner.test'] };
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(MONDAY);
    await generatePulseForBrand('b1');
    expect(sent.to).toEqual([['client@partner.test']]);
    expect(db.windows).toEqual([7]);
  });
});

describe('the first pulse after "Your first results are ready"', () => {
  const NOW = new Date('2026-11-17T09:00:00Z');

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(NOW);
    db.settings = { frequency: 'daily', recipients: null };
    // Both chose Daily: teammates who never saved get no pulse (#3817).
    db.prefs = [
      { user_id: 'u1', brand_id: null, frequency: 'daily' },
      { user_id: 'u2', brand_id: null, frequency: 'daily' },
    ];
  });
  afterEach(() => vi.useRealTimers());

  it('leaves out whoever got it in the last 24 hours, and still records the pulse', async () => {
    db.welcomed = [{ id: 'u1' }];
    expect(await generatePulseForBrand('b1')).toMatchObject({ generated: true, emailSent: true });
    expect(sent.to).toEqual([['bo@acme.test']]);
    // Only the last 24 hours count.
    expect(db.since).toEqual(['2026-11-16T09:00:00.000Z']);
    // Recorded as the brand's first, so the next pulse is no longer one.
    expect(db.inserts).toHaveLength(1);
    expect(hooks.calls).toBe(1);
  });

  it('records the first pulse even when everyone just got it', async () => {
    db.welcomed = [{ id: 'u1' }, { id: 'u2' }];
    expect(await generatePulseForBrand('b1')).toMatchObject({ generated: true, emailSent: false });
    expect(sent.to).toEqual([]);
    expect(db.inserts).toHaveLength(1);
  });

  it('matches a set list whatever its case', async () => {
    db.settings = { frequency: 'daily', recipients: ['ANA@acme.test', 'client@partner.test'] };
    db.welcomed = [{ id: 'u1' }];
    await generatePulseForBrand('b1');
    // Bo, who chose Daily, still gets his.
    expect(sent.to).toEqual([['client@partner.test', 'bo@acme.test']]);
  });

  it('mails everyone when nobody got it lately (older or never)', async () => {
    // The read answers only the last 24 hours: older stamps and none are not in it.
    db.welcomed = [];
    await generatePulseForBrand('b1');
    expect(sent.to).toEqual([['ana@acme.test', 'bo@acme.test']]);
  });

  it('mails everyone when the read fails', async () => {
    db.welcomedError = { code: '503' };
    db.welcomed = null;
    await generatePulseForBrand('b1');
    expect(sent.to).toEqual([['ana@acme.test', 'bo@acme.test']]);
  });

  it('leaves later pulses alone, and does not read the stamps for them', async () => {
    db.pulses = 3;
    db.welcomed = [{ id: 'u1' }];
    await generatePulseForBrand('b1');
    expect(sent.to).toEqual([['ana@acme.test', 'bo@acme.test']]);
    expect(db.since).toEqual([]);
  });
});

describe('emailsOf', () => {
  it('reads each person once, keeps their order and skips those without an e-mail', async () => {
    expect(await emailsOf(['u3', 'u1', 'u9', 'u1'])).toEqual([
      'Cem@Acme.test',
      'ana@acme.test',
      'ana@acme.test',
    ]);
    expect(db.lookups).toEqual(['u3', 'u1', 'u9']);
  });

  it('answers a later ask for the same people without reading them again', async () => {
    await emailsOf(['u1', 'u2']);
    expect(await emailsOf(['u2', 'u1'])).toEqual(['bo@acme.test', 'ana@acme.test']);
    expect(db.lookups).toEqual(['u1', 'u2']);
    forgetEmails();
    await emailsOf(['u1']);
    expect(db.lookups).toEqual(['u1', 'u2', 'u1']);
  });
});

describe('carriedOverChoices', () => {
  it("counts When notable, the default, as Weekly, and keeps the brand's other frequencies", () => {
    expect(carriedOverChoices(null, 'ana@acme.test')).toEqual({
      pulse: 'weekly',
      traffic: 'weekly',
    });
    expect(carriedOverChoices({ frequency: 'daily' }, 'ana@acme.test')).toEqual({
      pulse: 'daily',
      traffic: 'weekly',
    });
    expect(carriedOverChoices({ frequency: 'off' }, 'ana@acme.test')).toEqual({
      pulse: 'off',
      traffic: 'off',
    });
    expect(carriedOverChoices({ traffic_digest: false }, 'ana@acme.test')).toEqual({
      pulse: 'weekly',
      traffic: 'off',
    });
  });

  it('gives nothing to a teammate a set list leaves out, whatever its case', () => {
    const settings = { frequency: 'notable', recipients: ['ANA@acme.test'] };
    expect(carriedOverChoices(settings, 'ana@acme.test').pulse).toBe('weekly');
    expect(carriedOverChoices(settings, 'bo@acme.test')).toEqual({ pulse: 'off', traffic: 'off' });
  });
});

describe('teamChoices', () => {
  it("takes a teammate's own choice, else Off, for each reader", async () => {
    db.prefs = [{ user_id: 'u1', brand_id: null, frequency: 'daily' }];
    const team = await teamChoices('org-1', 'b1', { frequency: 'notable', recipients: null });
    // The mock answers both kinds with the same rows: Ana saved, Bo didn't,
    // so his start off (#3817), whatever the brand sends.
    expect(team.get('u1')).toEqual({ pulse: 'daily', traffic: 'daily' });
    expect(team.get('u2')).toEqual({ pulse: 'off', traffic: 'off' });
  });
});

describe('outsideAddresses', () => {
  it("keeps only the addresses of no one in the workspace, those who can't see the brand included", async () => {
    asked.outsiders = ['u3'];
    expect(
      await outsideAddresses('org-1', 'b1', [
        'ANA@acme.test',
        'client@partner.test',
        'cem@acme.test',
      ]),
    ).toEqual(['client@partner.test']);
  });
});
