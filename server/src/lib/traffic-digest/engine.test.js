import fs from 'node:fs';
import path from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Sending the AI Traffic weekly digest (AT-013): Mondays, cloud only, once a
 * week per brand, to the pulse's recipients, unless turned off.
 */

const state = vi.hoisted(() => ({
  brand: { id: 'b1', name: 'Acme', organization_id: 'o1', is_active: true },
  settings: null,
  existing: null,
  claimError: null,
  inserted: [],
  updated: [],
  deleted: [],
  rpcCalls: [],
  rpcFailures: 0,
  updateFailures: 0,
  rpc: {},
  /** Members with a UI language (profiles), and their sign-in e-mails. */
  languages: [],
  emails: {},
}));

vi.mock('../../config/supabase.js', () => {
  const single = (data) => ({
    single: async () => ({ data }),
    maybeSingle: async () => ({ data }),
  });
  return {
    default: {
      from: (table) => ({
        select: () => {
          const chain = {
            eq: (column, value) => {
              if (table === 'brands') state.brandFilters.push([column, value]);
              return chain;
            },
            single: async () => ({
              data:
                table === 'brands'
                  ? state.brand
                  : table === 'organizations'
                    ? { subscription_status: 'active' }
                    : null,
            }),
            maybeSingle: async () => ({
              data: table === 'pulse_settings' ? state.settings : state.existing,
            }),
          };
          // The members with a UI language set (LOC-008).
          if (table === 'profiles') {
            chain.not = async () => ({ data: state.languages, error: null });
          }
          // The sweep reads the active brands a page at a time.
          if (table === 'brands') {
            chain.order = () => chain;
            chain.range = async () => ({ data: state.listBrands ?? [], error: null });
          }
          return chain;
        },
        insert: (row) => {
          state.inserted.push({ table, row });
          return {
            select: () => ({
              single: async () =>
                state.claimError ? { error: state.claimError } : { data: { id: 'd1' } },
            }),
          };
        },
        update: (patch) => ({
          eq: async () => {
            // A test may fail the writes, as a dropped connection would.
            if (state.updateFailures > 0) {
              state.updateFailures -= 1;
              return { error: { message: 'connection reset' } };
            }
            state.updated.push({ table, patch });
            return { error: null };
          },
        }),
        delete: () => ({
          eq: async (_col, id) => {
            state.deleted.push({ table, id });
            return { error: null };
          },
        }),
      }),
      auth: {
        admin: {
          getUserById: async (id) => ({
            data: { user: state.emails[id] ? { email: state.emails[id] } : null },
          }),
        },
      },
      rpc: (name, params) => {
        state.rpcCalls.push({ name, params });
        // A test may fail the first reads, as a transient error would.
        if (state.rpcFailures > 0) {
          state.rpcFailures -= 1;
          const failed = { data: null, error: { message: 'connection reset' } };
          return Object.assign(Promise.resolve(failed), single(null));
        }
        const answer = { data: state.rpc[name]?.(params) ?? null, error: null };
        return Object.assign(Promise.resolve(answer), single(answer.data));
      },
    },
  };
});
const logger = vi.hoisted(() => ({ info: vi.fn(), warn: vi.fn(), error: vi.fn() }));
vi.mock('../logger.js', () => ({ logger, default: logger }));
// 'sent', 'refused', 'unknown' or 'skipped', as deliverEmail says.
const deliverEmail = vi.fn(async () => 'sent');
vi.mock('../email.js', () => ({ deliverEmail: (...args) => deliverEmail(...args) }));
vi.mock('../pulse/engine.js', () => ({
  appUrl: () => 'https://app.example.com',
  resolveRecipients: async (_org, settings) => settings?.recipients ?? ['team@acme.example'],
}));
// People's own choices (00554): none saved unless a test says so. `members`
// are the workspace's addresses: they read the digest in the weekly e-mail.
const choices = vi.hoisted(() => ({
  value: { savers: new Set(), people: new Map() },
  asked: [],
  members: [],
}));
vi.mock('../pulse/audience.js', async (original) => ({
  ...(await original()),
  brandChoices: async (...args) => (choices.asked.push(args), choices.value),
  outsideAddresses: async (_org, _brand, list) =>
    list.filter((address) => !choices.members.includes(address.toLowerCase())),
}));
vi.mock('../untracked-queries.js', () => ({ untrackedGoogleQueries: async () => ({ count: 0 }) }));
let cloud = true;
vi.mock('../../config/plans.js', () => ({
  isCloud: () => cloud,
  isSubscriptionActive: () => true,
  isSubscriptionPaid: () => true,
}));

const { sendTrafficDigestForBrand, sendTrafficDigests } = await import('./engine.js');
const { forgetEmails } = await import('../pulse/audience.js');

const MONDAY = new Date('2026-10-19T03:00:00Z');

beforeEach(() => {
  forgetEmails();
  Object.assign(state, {
    settings: null,
    existing: null,
    claimError: null,
    inserted: [],
    updated: [],
    deleted: [],
    rpcCalls: [],
    rpcFailures: 0,
    updateFailures: 0,
    listBrands: null,
    brandFilters: [],
    languages: [],
    emails: {},
    rpc: {
      ai_traffic_merged: (p) =>
        p.p_from === '2026-10-12T00:00:00.000Z'
          ? { visits: 36, platforms: [{ platform: 'chatgpt.com', visits: 36 }], pages: [] }
          : { visits: 60, platforms: [{ platform: 'chatgpt.com', visits: 60 }], pages: [] },
      ga_traffic_totals: () => null,
      ai_traffic_pages: () => ({ counts: { cited_not_clicked: 2 } }),
      ai_traffic_broken_links: () => ({ count: 0, rows: [] }),
    },
  });
  choices.value = { savers: new Set(), people: new Map() };
  choices.asked = [];
  choices.members = [];
  deliverEmail.mockReset().mockResolvedValue('sent');
  logger.warn.mockReset();
  logger.error.mockReset();
  cloud = true;
});

describe('sendTrafficDigestForBrand', () => {
  it('sends each recipient the digest in their own language, one send per language (LOC-008)', async () => {
    const file = path.join(process.env.ANSVISOR_TEST_MESSAGES_DIR, 'de.json');
    fs.writeFileSync(
      file,
      JSON.stringify({
        trafficDigest: {
          subject: '{brand} KI-Traffic letzte Woche: {count}{change}',
          visitCount: '{count, plural, one {# KI-Besuch} other {# KI-Besuche}}',
          change: { platformDown: '{name}: {count} KI-Besuche, vorher {before}.' },
        },
      }),
    );
    try {
      const { forgetMessages } = await import('../i18n.js');
      forgetMessages();
      state.settings = { recipients: ['ana@acme.example', 'client@else.example'] };
      state.languages = [{ id: 'u1', ui_language: 'de' }];
      state.emails = { u1: 'ana@acme.example' };
      expect(await sendTrafficDigestForBrand('b1', { now: MONDAY })).toMatchObject({
        emailSent: true,
        recipients: 2,
      });
      expect(deliverEmail).toHaveBeenCalledTimes(2);
      const mails = deliverEmail.mock.calls.map(([mail]) => mail);
      const german = mails.find((mail) => mail.to[0] === 'ana@acme.example');
      expect(german.to).toEqual(['ana@acme.example']);
      expect(german.subject).toBe('Acme KI-Traffic letzte Woche: 36 KI-Besuche (−40\u00a0%)');
      expect(german.html).toContain('<html lang="de">');
      expect(german.html).toContain('ChatGPT: 36 KI-Besuche, vorher 60.');
      // What German lacks reads English.
      expect(german.html).toContain('Open AI Traffic →');
      const english = mails.find((mail) => mail.to[0] === 'client@else.example');
      expect(english.subject).toBe('Acme AI traffic last week: 36 AI visits (−40%)');
      expect(state.updated.at(-1).patch).toMatchObject({ email_recipient_count: 2 });
    } finally {
      fs.rmSync(file, { force: true });
      const { forgetMessages } = await import('../i18n.js');
      forgetMessages();
    }
  });

  it("claims the week, then mails last week's line and changes to the pulse's recipients", async () => {
    expect(await sendTrafficDigestForBrand('b1', { now: MONDAY })).toEqual({
      sent: true,
      emailSent: true,
      recipients: 1,
    });
    expect(state.inserted[0]).toMatchObject({
      table: 'ai_traffic_digests',
      row: { brand_id: 'b1', week_start: '2026-10-12' },
    });
    const [mail] = deliverEmail.mock.calls[0];
    expect(mail.to).toEqual(['team@acme.example']);
    expect(mail.subject).toBe('Acme AI traffic last week: 36 AI visits (−40%)');
    expect(mail.html).toContain('2 pages are cited in AI answers but get no clicks.');
    expect(mail.html).toContain('ChatGPT sent 36 AI visits, down from 60.');
    expect(mail.headers).toEqual({
      'List-Unsubscribe': '<https://app.example.com/dashboard/settings?tab=notifications>',
    });
    // Marked sent before it went, then what went out.
    expect(state.updated.map((u) => u.patch)).toEqual([
      { sent_at: expect.any(String) },
      { email_sent: true, email_recipient_count: 1, sent_at: expect.any(String) },
    ]);
  });

  it('names only pages a source other than the public beacon knows (00194)', async () => {
    state.rpc.ai_traffic_merged = (p) =>
      p.p_from === '2026-10-12T00:00:00.000Z'
        ? {
            visits: 36,
            platforms: [{ platform: 'chatgpt.com', visits: 36 }],
            pages: [
              { page: '/menu', visits: 30 },
              { page: '/cheap-pills', visits: 6 },
            ],
          }
        : { visits: 30, platforms: [{ platform: 'chatgpt.com', visits: 30 }], pages: [] };
    state.rpc.ai_traffic_known_pages = () => ['/menu'];

    await sendTrafficDigestForBrand('b1', { now: MONDAY });

    const asked = state.rpcCalls.find((c) => c.name === 'ai_traffic_known_pages');
    expect(asked.params).toEqual({ p_brand_id: 'b1', p_pages: ['/cheap-pills', '/menu'] });
    const [mail] = deliverEmail.mock.calls[0];
    expect(mail.html).toContain('/menu got 30 AI visits, none the week before.');
    expect(mail.html).not.toContain('cheap-pills');
  });

  // gkhngyk on #1229: the broken-link line printed the first row's page and
  // redirect whatever they were, and the beacon is public.
  it('names a broken link only when it is cited or known, and counts the rest', async () => {
    state.rpc.ai_traffic_broken_links = () => ({
      count: 3,
      rows: [
        { page: '/win-a-prize', target: '/prizes', visits: 6, citations: 0 },
        { page: '/old-menu', target: '/menu', visits: 3, citations: 0 },
        { page: '/typo', target: '/', visits: 1, citations: 0 },
      ],
    });
    state.rpc.ai_traffic_known_pages = () => ['/menu'];

    await sendTrafficDigestForBrand('b1', { now: MONDAY });

    const read = state.rpcCalls.find((c) => c.name === 'ai_traffic_broken_links');
    expect(read.params.p_limit).toBe(50);
    const asked = state.rpcCalls.find((c) => c.name === 'ai_traffic_known_pages');
    expect(asked.params).toEqual({ p_brand_id: 'b1', p_pages: ['/prizes', '/win-a-prize'] });
    const [mail] = deliverEmail.mock.calls[0];
    expect(mail.html).toContain('2 pages AI visitors landed on don’t exist.');
    expect(mail.html).not.toContain('win-a-prize');
    expect(mail.html).not.toContain('/prizes');
  });

  it("reads each week to its Sunday's last second, so the Monday between them counts once", async () => {
    await sendTrafficDigestForBrand('b1', { now: MONDAY });
    const merged = state.rpcCalls.filter((c) => c.name === 'ai_traffic_merged');
    expect(merged.map((c) => [c.params.p_from, c.params.p_to, c.params.p_to_inclusive])).toEqual([
      ['2026-10-12T00:00:00.000Z', '2026-10-18T23:59:59.000Z', true],
      ['2026-10-05T00:00:00.000Z', '2026-10-11T23:59:59.000Z', true],
    ]);
  });

  it('tries a failing read again before giving the week up', async () => {
    state.rpcFailures = 2;
    expect(await sendTrafficDigestForBrand('b1', { now: MONDAY, retryWaitMs: 0 })).toMatchObject({
      sent: true,
    });
    state.rpcFailures = 9;
    state.inserted = [];
    await expect(sendTrafficDigestForBrand('b1', { now: MONDAY, retryWaitMs: 0 })).rejects.toThrow(
      'connection reset',
    );
    // Nothing was claimed: Tuesday's sweep tries the week again.
    expect(state.inserted).toEqual([]);
  });

  it('gives the week back when Resend refuses the e-mail', async () => {
    deliverEmail.mockResolvedValue('refused');
    await expect(sendTrafficDigestForBrand('b1', { now: MONDAY })).rejects.toThrow(
      'Resend refused the digest',
    );
    expect(state.deleted).toEqual([{ table: 'ai_traffic_digests', id: 'd1' }]);

    // Without Resend set up, nothing could go out: the week is done.
    deliverEmail.mockResolvedValue('skipped');
    state.deleted = [];
    expect(await sendTrafficDigestForBrand('b1', { now: MONDAY })).toMatchObject({
      sent: true,
      emailSent: false,
    });
    expect(state.deleted).toEqual([]);
  });

  it("keeps the week when Resend gave no answer: it may have gone, and isn't sent twice", async () => {
    deliverEmail.mockResolvedValue('unknown');
    expect(await sendTrafficDigestForBrand('b1', { now: MONDAY })).toMatchObject({
      sent: true,
      emailSent: false,
    });
    expect(state.deleted).toEqual([]);
    expect(state.updated.at(-1).patch).toMatchObject({ sent_at: expect.any(String) });
    expect(logger.warn).toHaveBeenCalledWith(
      expect.objectContaining({ brandId: 'b1', week: '2026-10-12' }),
      '[traffic-digest] no answer from Resend; the week is not sent again',
    );
  });

  it('tries a failing write again; a send it cannot record keeps its claim', async () => {
    // The mark before the send fails twice, then holds.
    state.updateFailures = 2;
    expect(await sendTrafficDigestForBrand('b1', { now: MONDAY, retryWaitMs: 0 })).toMatchObject({
      sent: true,
      emailSent: true,
    });
    expect(state.updated).toHaveLength(2);

    // The mark never holds: nothing is sent, and the week is given back.
    state.updated = [];
    state.updateFailures = 3;
    deliverEmail.mockClear();
    await expect(sendTrafficDigestForBrand('b1', { now: MONDAY, retryWaitMs: 0 })).rejects.toThrow(
      'connection reset',
    );
    expect(deliverEmail).not.toHaveBeenCalled();
    expect(state.deleted).toEqual([{ table: 'ai_traffic_digests', id: 'd1' }]);

    // The record after the send never holds: the claim, marked sent, stays.
    state.deleted = [];
    state.updated = [];
    deliverEmail.mockImplementation(async () => {
      state.updateFailures = 3;
      return 'sent';
    });
    expect(await sendTrafficDigestForBrand('b1', { now: MONDAY, retryWaitMs: 0 })).toMatchObject({
      sent: true,
      emailSent: true,
    });
    expect(state.updated.map((u) => u.patch)).toEqual([{ sent_at: expect.any(String) }]);
    expect(state.deleted).toEqual([]);
    expect(logger.error).toHaveBeenCalledWith(
      expect.objectContaining({ brandId: 'b1', week: '2026-10-12' }),
      '[traffic-digest] recording the send failed',
    );
  });

  it('takes over a claim a stopped sweep left, and leaves one still in progress', async () => {
    state.existing = { id: 'd0', sent_at: null, created_at: '2026-10-19T02:50:00Z' };
    expect(await sendTrafficDigestForBrand('b1', { now: MONDAY })).toEqual({
      skipped: 'in_progress',
    });
    state.existing = { id: 'd0', sent_at: null, created_at: '2026-10-19T01:00:00Z' };
    expect(await sendTrafficDigestForBrand('b1', { now: MONDAY })).toMatchObject({ sent: true });
    expect(state.deleted).toEqual([{ table: 'ai_traffic_digests', id: 'd0' }]);
  });

  it('sends nothing when turned off, already sent, or without AI visits', async () => {
    state.settings = { recipients: null, traffic_digest: false };
    expect(await sendTrafficDigestForBrand('b1', { now: MONDAY })).toEqual({ skipped: 'off' });

    // Nor where the brand's pulse is off.
    state.settings = { recipients: null, traffic_digest: true, frequency: 'off' };
    expect(await sendTrafficDigestForBrand('b1', { now: MONDAY })).toEqual({ skipped: 'off' });

    state.settings = null;
    state.existing = {
      id: 'd0',
      sent_at: '2026-10-19T03:01:00Z',
      created_at: '2026-10-19T03:00:00Z',
    };
    expect(await sendTrafficDigestForBrand('b1', { now: MONDAY })).toEqual({
      skipped: 'already_sent',
    });

    state.existing = null;
    state.rpc.ai_traffic_merged = () => ({ visits: 0, platforms: [], pages: [] });
    expect(await sendTrafficDigestForBrand('b1', { now: MONDAY })).toEqual({
      skipped: 'no_traffic',
    });
    expect(deliverEmail).not.toHaveBeenCalled();
    expect(state.inserted).toEqual([]);
  });

  it("asks for people's own choices about the brand's digest", async () => {
    await sendTrafficDigestForBrand('b1', { now: MONDAY });
    expect(choices.asked).toEqual([['o1', 'b1', 'traffic_digest']]);
  });

  it('leaves out a teammate who turned it off, and keeps the rest of the list', async () => {
    state.settings = { recipients: ['ana@acme.example', 'client@else.example'] };
    state.emails = { u1: 'Ana@Acme.example' };
    choices.value = { savers: new Set(['u1']), people: new Map([['u1', 'off']]) };
    expect(await sendTrafficDigestForBrand('b1', { now: MONDAY })).toMatchObject({
      emailSent: true,
      recipients: 1,
    });
    expect(deliverEmail.mock.calls.map(([mail]) => mail.to)).toEqual([['client@else.example']]);
  });

  it('leaves the team to the weekly e-mail, and mails only outside recipients', async () => {
    state.settings = { recipients: ['ana@acme.example', 'client@else.example'] };
    choices.members = ['ana@acme.example', 'bo@acme.example'];
    expect(await sendTrafficDigestForBrand('b1', { now: MONDAY })).toMatchObject({
      emailSent: true,
      recipients: 1,
    });
    expect(deliverEmail.mock.calls.map(([mail]) => mail.to)).toEqual([['client@else.example']]);

    // A teammate who picked Weekly reads it in the weekly e-mail, not here.
    deliverEmail.mockClear();
    state.settings = { recipients: null, traffic_digest: true };
    state.rpc.ai_traffic_merged = () => ({ visits: 40, platforms: [], pages: [] });
    choices.members = ['team@acme.example', 'bo@acme.example'];
    state.emails = { u2: 'bo@acme.example' };
    choices.value = { savers: new Set(['u2']), people: new Map([['u2', 'weekly']]) };
    state.existing = null;
    expect(await sendTrafficDigestForBrand('b1', { now: MONDAY })).toMatchObject({
      emailSent: false,
      recipients: 0,
    });
    expect(deliverEmail).not.toHaveBeenCalled();
  });

  it("sends nothing on its own while the brand's own is off, whoever picked it", async () => {
    state.settings = { recipients: null, traffic_digest: false };
    choices.value = { savers: new Set(['u2']), people: new Map([['u2', 'weekly']]) };
    expect(await sendTrafficDigestForBrand('b1', { now: MONDAY })).toEqual({ skipped: 'off' });
  });

  it('loses a race for the week quietly', async () => {
    state.claimError = { code: '23505', message: 'duplicate key' };
    expect(await sendTrafficDigestForBrand('b1', { now: MONDAY })).toEqual({
      skipped: 'already_sent',
    });
    expect(deliverEmail).not.toHaveBeenCalled();
  });
});

describe('sendTrafficDigests', () => {
  it('runs Monday to Wednesday, for a week left unsent, in the cloud only', async () => {
    state.listBrands = [];
    expect(await sendTrafficDigests({ now: new Date('2026-10-21T03:00:00Z') })).toEqual({
      sent: 0,
    });
    expect(await sendTrafficDigests({ now: new Date('2026-10-22T03:00:00Z') })).toEqual({
      skipped: 'not_send_day',
    });
    cloud = false;
    expect(await sendTrafficDigests({ now: MONDAY })).toEqual({ skipped: 'self_hosted' });
  });

  it('never mails about a demo brand (00380)', async () => {
    state.listBrands = [];
    await sendTrafficDigests({ now: MONDAY });
    expect(state.brandFilters).toEqual([
      ['is_active', true],
      ['is_demo', false],
    ]);
  });

  it("sends every active brand's digest and counts them", async () => {
    state.listBrands = [{ id: 'b1' }];
    const result = await sendTrafficDigests({ now: MONDAY });
    expect(result).toEqual({ sent: 1 });
  });
});
