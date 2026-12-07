import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// The three reads: due actions (lte), drafts in review (a plain await) and the week (or).
const db = vi.hoisted(() => ({ due: [], drafts: [], week: [] }));
vi.mock('../../config/supabase.js', () => ({
  default: {
    from: (table) => {
      let kind = table === 'content_drafts' ? 'drafts' : 'due';
      const rows = () => db[kind];
      const chain = {
        select: () => chain,
        in: () => chain,
        not: () => chain,
        lte: () => chain,
        eq: () => chain,
        order: () => chain,
        or: () => ((kind = 'week'), chain),
        range: async (from, to) => ({ data: rows().slice(from, to + 1), error: null }),
        then: (resolve) => resolve({ data: rows(), error: null }),
      };
      return chain;
    },
  },
}));
// Each kind's choices: kind → (person → choice).
const audience = vi.hoisted(() => ({ byKind: {} }));
vi.mock('./choices.js', async (importOriginal) => ({
  ...(await importOriginal()),
  brandAudience: async (_org, _brand, kind) => audience.byKind[kind] ?? new Map(),
  ofActiveWorkspaces: async (groups) => groups,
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

const { renderWeeklyDigest, sendWeeklyDigests } = await import('./weekly-digest.js');

const brands = { name: 'Acme', organization_id: 'o1' };
const action = (id, no, extra = {}) => ({
  id,
  brand_id: 'b1',
  action_no: no,
  brand_no: no,
  category: 'fix',
  brands,
  ...extra,
});
const draft = (id, title) => ({ id, brand_id: 'b1', title, updated_at: '', brands });
const MONDAY = new Date('2026-11-23T07:00:00Z');
const TUESDAY = new Date('2026-11-24T07:00:00Z');
const choices = (entries) => new Map(entries);

beforeEach(() => {
  vi.stubEnv('RESEND_API_KEY', 'k');
  vi.stubEnv('RESEND_FROM_EMAIL', 'hi@ansvisor.test');
  db.due = [];
  db.drafts = [];
  db.week = [];
  audience.byKind = {};
  claims.taken = new Set();
  sendEmail.mockClear();
});
afterEach(() => vi.unstubAllEnvs());

describe('the weekly e-mail', () => {
  it('puts each section under its own heading, with a lead line and one button each', () => {
    const { subject, html } = renderWeeklyDigest(
      {
        brand: 'Acme',
        today: '2026-11-23',
        due: [action('a1', 5, { due_date: '2026-11-20' })],
        drafts: [draft('d1', 'Pricing FAQ'), draft('d2', 'A'), draft('d3', 'B'), draft('d4', 'C')],
        week: { completed: 0, open: 9, next: [action('a1', 5)] },
      },
      'en',
    );
    expect(subject).toBe('Acme: your week');
    expect(html).toContain(
      '1 action of yours is due or late. 4 drafts wait for your review. No action was completed in the last seven days.',
    );
    expect(html).toContain('An action of yours is due');
    expect(html).toContain('AC-05 · Fix · due Nov 20, 3 days late');
    // Three drafts named, the rest counted.
    expect(html).toContain('Pricing FAQ');
    expect(html).toContain('and 1 more');
    expect(html).not.toContain('>C<');
    expect(html).toContain('The week in the Action Center');
    expect(html.match(/<h2 /g)).toHaveLength(3);
    expect(html).toContain('these e-mails are set to Weekly for Acme');
  });

  it('leaves out the sections a person doesn’t get', () => {
    const { html } = renderWeeklyDigest(
      { brand: 'Acme', today: '2026-11-23', drafts: [draft('d1', 'Pricing FAQ')] },
      'en',
    );
    expect(html.match(/<h2 /g)).toHaveLength(1);
    expect(html).not.toContain('Action Center');
  });
});

describe('sending the weekly e-mails', () => {
  beforeEach(() => {
    db.due = [
      action('a1', 5, { due_date: '2026-11-20', assignee_id: 'ana' }),
      action('a2', 6, { due_date: '2026-11-20', assignee_id: 'bo' }),
    ];
    db.drafts = [draft('d1', 'Pricing FAQ')];
    db.week = [action('a1', 5, { status: 'new', priority_score: 10 })];
  });

  it('sends one e-mail per person and brand on Mondays, once, with only their Weekly sections', async () => {
    audience.byKind = {
      due_actions: choices([
        ['ana', 'weekly'],
        ['bo', 'daily'],
        ['cy', 'weekly'],
      ]),
      drafts_review: choices([
        ['ana', 'weekly'],
        ['bo', 'weekly'],
        ['cy', 'off'],
      ]),
      weekly_actions: choices([
        ['ana', 'weekly'],
        ['bo', 'off'],
        ['cy', 'off'],
      ]),
    };
    expect(await sendWeeklyDigests(TUESDAY)).toBe(0);
    expect(await sendWeeklyDigests(MONDAY)).toBe(2);
    const mails = Object.fromEntries(sendEmail.mock.calls.map(([mail]) => [mail.to[0], mail.html]));
    // Ana: all three.
    expect(mails['ana@acme.test'].match(/<h2 /g)).toHaveLength(3);
    // Bo: drafts only (his due actions go daily); Cy: nothing assigned, nothing else chosen.
    expect(mails['bo@acme.test'].match(/<h2 /g)).toHaveLength(1);
    expect(mails['bo@acme.test']).toContain('Pricing FAQ');
    expect(mails['cy@acme.test']).toBeUndefined();
    expect(await sendWeeklyDigests(MONDAY)).toBe(0);
  });

  it('sends nothing to someone who turned every weekly e-mail off', async () => {
    audience.byKind = {
      due_actions: choices([['ana', 'off']]),
      drafts_review: choices([['ana', 'daily']]),
      weekly_actions: choices([['ana', 'off']]),
    };
    expect(await sendWeeklyDigests(MONDAY)).toBe(0);
    expect(sendEmail).not.toHaveBeenCalled();
  });
});
