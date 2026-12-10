import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * A tiny brand_visibility_alerts: the select reads db.lines, an update
 * patches the row it names (only an armed one with .is('alerted_at', null))
 * and returns what it changed.
 */
const db = vi.hoisted(() => ({ lines: [], updates: [], error: null }));
vi.mock('../../config/supabase.js', () => ({
  default: {
    from: () => {
      let patch = null;
      const filters = [];
      const chain = {
        select: () => chain,
        update: (values) => {
          patch = values;
          return chain;
        },
        eq: (column, value) => {
          filters.push([column, value]);
          return chain;
        },
        is: (column, value) => {
          filters.push([column, value]);
          return chain;
        },
        then: (resolve) => {
          if (!patch) {
            return resolve(
              db.error ? { data: null, error: db.error } : { data: db.lines, error: null },
            );
          }
          const row = db.lines.find((line) =>
            filters.every(([column, value]) =>
              column.startsWith('brands.') ? true : (line[column] ?? null) === value,
            ),
          );
          if (!row) return resolve({ data: [], error: null });
          Object.assign(row, patch);
          db.updates.push({ brandId: row.brand_id, ...patch });
          return resolve({ data: [{ brand_id: row.brand_id }], error: null });
        },
      };
      return chain;
    },
  },
}));
/** Each brand's week, as ai_visibility_aggregates_daily gives it. */
const weeks = vi.hoisted(() => ({ byBrand: {}, asked: [] }));
vi.mock('../lifecycle-emails/reads.js', () => ({
  visibilityAggregates: async (brandId, days) => {
    weeks.asked.push({ brandId, ...days });
    return weeks.byBrand[brandId] ?? {};
  },
}));
const audience = vi.hoisted(() => ({ byBrand: {}, asked: [] }));
const workspaces = vi.hoisted(() => ({ inactive: new Set() }));
vi.mock('./choices.js', async (importOriginal) => ({
  ...(await importOriginal()),
  brandAudience: async (organizationId, brandId, kind) => {
    audience.asked.push({ organizationId, brandId, kind });
    return audience.byBrand[brandId] ?? new Map();
  },
  ofActiveWorkspaces: async (groups) =>
    groups.filter((group) => !workspaces.inactive.has(group.organizationId)),
}));
const claims = vi.hoisted(() => ({ taken: new Set() }));
vi.mock('./sends.js', async (importOriginal) => ({
  ...(await importOriginal()),
  claimSend: async ({ kind, userId, subject }) => {
    const key = `${kind}|${userId}|${subject}`;
    if (claims.taken.has(key)) return false;
    claims.taken.add(key);
    return true;
  },
  markSent: async () => undefined,
}));
vi.mock('../pulse/audience.js', () => ({
  emailsOf: async (ids) => ids.map((id) => `${id}@acme.test`),
}));
vi.mock('../i18n.js', async (importOriginal) => ({
  ...(await importOriginal()),
  uiLanguagesOf: async (ids) => new Map(ids.map((id) => [id, 'en'])),
}));
const sendEmail = vi.hoisted(() => vi.fn(async () => true));
vi.mock('../email.js', () => ({ sendEmail }));

const { decide, renderThresholdEmail, sendVisibilityThresholdAlerts, weekDays } =
  await import('./visibility-threshold.js');

const line = (brandId, threshold, extra = {}) => ({
  brand_id: brandId,
  organization_id: 'o1',
  threshold,
  alerted_at: null,
  brands: { name: `Brand ${brandId}`, organization_id: 'o1', is_demo: false, is_active: true },
  ...extra,
});
/** A week whose score is about `share` × 60 (mentions only, no citations or position). */
const week = (mentionAnswers, answers = 100) => ({
  answers,
  mention_answers: mentionAnswers,
  citation_answers: 0,
  position_factor: null,
});
const DAY1 = new Date('2026-12-10T06:30:00Z');
const DAY2 = new Date('2026-12-11T06:30:00Z');
const DAY3 = new Date('2026-12-12T06:30:00Z');

beforeEach(() => {
  vi.stubEnv('RESEND_API_KEY', 'k');
  vi.stubEnv('RESEND_FROM_EMAIL', 'hi@ansvisor.test');
  vi.stubEnv('PUBLIC_APP_URL', 'https://app.ansvisor.test');
  db.lines = [];
  db.updates = [];
  db.error = null;
  weeks.byBrand = {};
  weeks.asked = [];
  audience.byBrand = {};
  audience.asked = [];
  workspaces.inactive = new Set();
  claims.taken = new Set();
  sendEmail.mockClear();
});
afterEach(() => vi.unstubAllEnvs());

describe('decide', () => {
  it('alerts on a fall, stays quiet while below, re-arms once back', () => {
    expect(decide({ threshold: 40, alertedAt: null, score: 39.9 })).toBe('alert');
    expect(decide({ threshold: 40, alertedAt: '2026-12-10T06:30:00Z', score: 12 })).toBeNull();
    expect(decide({ threshold: 40, alertedAt: '2026-12-10T06:30:00Z', score: 40 })).toBe('rearm');
    expect(decide({ threshold: 40, alertedAt: null, score: 55 })).toBeNull();
  });

  it('does nothing with no score or no line', () => {
    expect(decide({ threshold: 40, alertedAt: null, score: null })).toBeNull();
    expect(decide({ threshold: null, alertedAt: null, score: 10 })).toBeNull();
    expect(decide({ threshold: 0, alertedAt: null, score: 10 })).toBeNull();
  });
});

describe('the score it checks', () => {
  it('covers the last seven whole UTC days, today included, as Portfolio', () => {
    expect(weekDays(new Date('2026-12-10T06:30:00Z'))).toEqual({
      from: '2026-12-04',
      to: '2026-12-10',
    });
  });
});

describe('the e-mail', () => {
  it('says the score, the line, the brand and links to Visibility and the settings', () => {
    const mail = renderThresholdEmail({ brand: 'Acme', score: 31.5, threshold: 40 }, 'en');
    expect(mail.subject).toBe('Acme: Visibility score 31.5, below your line of 40');
    expect(mail.html).toContain("Acme's Visibility score fell below 40");
    expect(mail.html).toContain('over the last 7 days is 31.5');
    expect(mail.html).toContain('https://app.ansvisor.test/dashboard/insights?');
    expect(mail.html).toContain('utm_campaign=visibility_threshold');
    expect(mail.html).toContain('/dashboard/settings?tab=notifications');
    expect(mail.html).toContain('Change your e-mails');
  });

  it('comes in the person’s language', () => {
    const mail = renderThresholdEmail({ brand: 'Acme', score: 31.5, threshold: 40 }, 'tr');
    expect(mail.subject).toBe('Acme: Görünürlük skoru 31,5, 40 sınırınızın altında');
  });
});

describe('the daily check', () => {
  it('e-mails the brand’s people once when the score falls below the line', async () => {
    db.lines = [line('b1', 40)];
    weeks.byBrand.b1 = week(50); // 30
    audience.byBrand.b1 = new Map([
      ['ana', 'on'],
      ['bo', 'on'],
    ]);

    const result = await sendVisibilityThresholdAlerts(DAY1);

    expect(result).toMatchObject({ checked: 1, alerted: 1, sent: 2 });
    expect(sendEmail).toHaveBeenCalledTimes(2);
    expect(sendEmail.mock.calls.map(([mail]) => mail.to[0])).toEqual([
      'ana@acme.test',
      'bo@acme.test',
    ]);
    expect(sendEmail.mock.calls[0][0].subject).toBe(
      'Brand b1: Visibility score 30, below your line of 40',
    );
    expect(db.lines[0]).toMatchObject({
      alerted_at: DAY1.toISOString(),
      last_score: 30,
      checked_at: DAY1.toISOString(),
    });
    expect(weeks.asked).toEqual([{ brandId: 'b1', from: '2026-12-04', to: '2026-12-10' }]);
    expect(audience.asked).toEqual([
      { organizationId: 'o1', brandId: 'b1', kind: 'visibility_threshold' },
    ]);
  });

  it('sends nothing more while the score stays below', async () => {
    db.lines = [line('b1', 40)];
    weeks.byBrand.b1 = week(50); // 30
    audience.byBrand.b1 = new Map([['ana', 'on']]);
    await sendVisibilityThresholdAlerts(DAY1);
    sendEmail.mockClear();

    weeks.byBrand.b1 = week(20); // 12, lower still
    const result = await sendVisibilityThresholdAlerts(DAY2);

    expect(result).toMatchObject({ checked: 1, alerted: 0, sent: 0 });
    expect(sendEmail).not.toHaveBeenCalled();
    expect(db.lines[0]).toMatchObject({ alerted_at: DAY1.toISOString(), last_score: 12 });
  });

  it('re-arms once the score is back at the line, and tells the next fall', async () => {
    db.lines = [line('b1', 40)];
    weeks.byBrand.b1 = week(50); // 30
    audience.byBrand.b1 = new Map([['ana', 'on']]);
    await sendVisibilityThresholdAlerts(DAY1);

    weeks.byBrand.b1 = week(Math.ceil((40 / 60) * 100)); // 40.2: back above
    const back = await sendVisibilityThresholdAlerts(DAY2);
    expect(back).toMatchObject({ rearmed: 1, sent: 0 });
    expect(db.lines[0].alerted_at).toBeNull();

    sendEmail.mockClear();
    weeks.byBrand.b1 = week(50); // 30 again
    const again = await sendVisibilityThresholdAlerts(DAY3);
    expect(again).toMatchObject({ alerted: 1, sent: 1 });
    expect(sendEmail).toHaveBeenCalledTimes(1);
    expect(db.lines[0].alerted_at).toBe(DAY3.toISOString());
  });

  it('does nothing for a brand with no line, and changes nothing with no answers', async () => {
    db.lines = [];
    expect(await sendVisibilityThresholdAlerts(DAY1)).toMatchObject({ checked: 0, sent: 0 });
    expect(weeks.asked).toEqual([]);

    db.lines = [line('b1', 40, { alerted_at: '2026-12-01T06:30:00.000Z' })];
    weeks.byBrand.b1 = {}; // no answers this week
    const result = await sendVisibilityThresholdAlerts(DAY1);
    expect(result).toMatchObject({ checked: 1, alerted: 0, rearmed: 0, sent: 0 });
    expect(sendEmail).not.toHaveBeenCalled();
    expect(db.lines[0]).toMatchObject({
      alerted_at: '2026-12-01T06:30:00.000Z',
      last_score: null,
    });
  });

  it('mails only the people who keep the alert on, and claims the fall once', async () => {
    db.lines = [line('b1', 40)];
    weeks.byBrand.b1 = week(50);
    audience.byBrand.b1 = new Map([
      ['ana', 'on'],
      ['bo', 'off'],
    ]);

    await sendVisibilityThresholdAlerts(DAY1);
    expect(sendEmail.mock.calls.map(([mail]) => mail.to[0])).toEqual(['ana@acme.test']);

    // A second run the same morning finds the fall told.
    sendEmail.mockClear();
    expect((await sendVisibilityThresholdAlerts(DAY1)).sent).toBe(0);

    // And one that raced it to the same fall finds each person's e-mail claimed.
    db.lines[0].alerted_at = null;
    const raced = await sendVisibilityThresholdAlerts(DAY1);
    expect(raced.sent).toBe(0);
    expect(sendEmail).not.toHaveBeenCalled();
  });

  it('leaves out inactive workspaces and a row whose workspace isn’t its brand’s', async () => {
    db.lines = [
      line('b1', 40),
      line('b2', 40, { organization_id: 'o2' }),
      line('b3', 40, {
        brands: { name: 'Other', organization_id: 'o9', is_demo: false, is_active: true },
      }),
    ];
    workspaces.inactive = new Set(['o2']);
    weeks.byBrand = { b1: week(50), b2: week(50), b3: week(50) };
    audience.byBrand = { b1: new Map([['ana', 'on']]) };

    const result = await sendVisibilityThresholdAlerts(DAY1);

    expect(result.checked).toBe(1);
    expect(weeks.asked.map((ask) => ask.brandId)).toEqual(['b1']);
  });

  it('sends nothing without Resend, and nothing on a database without 00607', async () => {
    db.lines = [line('b1', 40)];
    weeks.byBrand.b1 = week(50);
    audience.byBrand.b1 = new Map([['ana', 'on']]);
    vi.stubEnv('RESEND_API_KEY', '');
    expect((await sendVisibilityThresholdAlerts(DAY1)).checked).toBe(0);

    vi.stubEnv('RESEND_API_KEY', 'k');
    db.error = { code: '42P01', message: 'missing' };
    expect((await sendVisibilityThresholdAlerts(DAY1)).checked).toBe(0);
    expect(sendEmail).not.toHaveBeenCalled();
  });
});
