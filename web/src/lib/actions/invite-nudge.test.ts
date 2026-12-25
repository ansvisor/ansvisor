// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * "Share this with a teammate" (#3809): who is asked, what is found (no model
 * call, reads only), and the invite through the member invite.
 */

const USER = '99999999-9999-4999-8999-999999999999';
const ORG = 'oooooooo-oooo-4ooo-8ooo-oooooooooooo';
const BRAND = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';

const db = vi.hoisted(() => ({
  user: null as { id: string } | null,
  role: 'admin' as string,
  mayInvite: true,
  writable: true,
  canInvite: true,
  hidden: [] as unknown[],
  answers: [] as Record<string, unknown>[],
  lost: null as { cells: { promptId: string }[] } | null,
  visit: null as Record<string, unknown> | null,
  tables: [] as string[],
  invites: [] as unknown[][],
  inviteResults: [] as unknown[],
}));

/** A query that answers `result` however it is chained. */
function query(result: () => { data: unknown; error: unknown }) {
  const q: Record<string, unknown> = {};
  for (const m of ['select', 'eq', 'neq', 'gte', 'not', 'is', 'order', 'limit']) {
    q[m] = () => q;
  }
  q.maybeSingle = async () => result();
  q.then = (resolve: (v: unknown) => unknown) => resolve(result());
  return q;
}

function from(table: string) {
  db.tables.push(table);
  if (table === 'profiles') {
    return query(() => ({ data: { role: db.role, organization_id: ORG }, error: null }));
  }
  if (table === 'user_brand_state') {
    return query(() => ({ data: db.hidden.map((hidden) => ({ hidden })), error: null }));
  }
  if (table === 'prompt_results') return query(() => ({ data: db.answers, error: null }));
  if (table === 'ai_traffic_logs') return query(() => ({ data: db.visit, error: null }));
  throw new Error(`unexpected table ${table}`);
}

vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({
    auth: { getUser: async () => ({ data: { user: db.user } }) },
    from,
  }),
}));
vi.mock('@/lib/supabase/scoped', () => ({ dbClient: async () => ({ from }) }));
vi.mock('@/lib/custom-role-permissions', () => ({
  mayDoAdminWork: async () => db.mayInvite,
}));
vi.mock('@/lib/subscription-guard', () => ({
  assertWritable: async () => {
    if (!db.writable) throw new Error('read-only');
  },
}));
vi.mock('@/lib/actions/lost-prompts', () => ({ getLostPrompts: async () => db.lost }));
vi.mock('@/lib/actions/team', () => ({
  getTeamInfo: async () => ({ canInvite: db.canInvite }),
  inviteMember: async (...args: unknown[]) => {
    db.invites.push(args);
    return db.inviteResults.shift();
  },
}));

const { inviteFromNudge, readInviteNudge } = await import('./invite-nudge');

const answer = (promptId: string, brand: boolean, rival: string | null) => ({
  prompt_id: promptId,
  mention_count: brand ? 1 : 0,
  mention_position: brand ? 2 : null,
  competitor_mentions: rival
    ? [{ competitor_id: `c-${rival}`, name: rival, mention_count: 1, mention_position: 1 }]
    : [],
});

beforeEach(() => {
  db.user = { id: USER };
  db.role = 'admin';
  db.mayInvite = true;
  db.writable = true;
  db.canInvite = true;
  db.hidden = [];
  db.answers = [];
  db.lost = null;
  db.visit = null;
  db.tables = [];
  db.invites = [];
  db.inviteResults = [];
});

describe('readInviteNudge', () => {
  it('names the competitor ahead of the brand on the most prompts', async () => {
    db.answers = [answer('p1', false, 'Profound'), answer('p2', true, 'Profound')];
    expect(await readInviteNudge(BRAND)).toEqual({ kind: 'rival', rival: 'Profound', prompts: 2 });
  });

  it('falls back to prompts lost this week, then to an AI visit', async () => {
    db.lost = { cells: [{ promptId: 'p1' }, { promptId: 'p1' }, { promptId: 'p2' }] };
    expect(await readInviteNudge(BRAND)).toEqual({ kind: 'lost', prompts: 2 });
    db.lost = { cells: [] };
    db.visit = { source_platform: 'chatgpt.com' };
    expect(await readInviteNudge(BRAND)).toEqual({ kind: 'visit', platform: 'chatgpt.com' });
  });

  it('finds nothing without a finding', async () => {
    db.answers = [answer('p1', true, null)];
    expect(await readInviteNudge(BRAND)).toBeNull();
  });

  it('is only for people who can invite, in a writable workspace with a seat left', async () => {
    db.answers = [answer('p1', false, 'Profound')];
    db.mayInvite = false;
    expect(await readInviteNudge(BRAND)).toBeNull();
    db.mayInvite = true;
    // Read-only, or the demo brand: assertWritable refuses.
    db.writable = false;
    expect(await readInviteNudge(BRAND)).toBeNull();
    db.writable = true;
    db.canInvite = false;
    expect(await readInviteNudge(BRAND)).toBeNull();
    db.user = null;
    expect(await readInviteNudge(BRAND)).toBeNull();
    expect(await readInviteNudge('not-a-brand')).toBeNull();
  });

  it('stays away once hidden on any of the person’s brands', async () => {
    db.answers = [answer('p1', false, 'Profound')];
    db.hidden = [{}, { 'invite-teammate': null }];
    expect(await readInviteNudge(BRAND)).toBeNull();
    expect(db.tables).not.toContain('prompt_results');
  });
});

describe('inviteFromNudge', () => {
  it('invites an Analyst with every brand through the member invite', async () => {
    db.inviteResults = [{ inviteLink: 'https://x/invite/t', emailSent: true }];
    expect(await inviteFromNudge(BRAND, 'pat@example.com')).toEqual({
      inviteLink: 'https://x/invite/t',
      emailSent: true,
    });
    expect(db.invites).toEqual([['pat@example.com', 'analyst']]);
  });

  it('shares only the brand when the inviter may not share them all', async () => {
    db.inviteResults = [
      { error: 'no', code: 'beyond_own_access' },
      { inviteLink: 'https://x/invite/t', emailSent: false },
    ];
    expect(await inviteFromNudge(BRAND, 'pat@example.com')).toEqual({
      inviteLink: 'https://x/invite/t',
      emailSent: false,
    });
    expect(db.invites[1]).toEqual([
      'pat@example.com',
      'analyst',
      { scope: 'selected', brandIds: [BRAND] },
    ]);
  });

  it('passes other refusals on, and checks the plan first', async () => {
    db.inviteResults = [{ error: 'dup', code: 'already_invited' }];
    expect(await inviteFromNudge(BRAND, 'pat@example.com')).toEqual({
      error: 'dup',
      code: 'already_invited',
    });
    db.writable = false;
    await expect(inviteFromNudge(BRAND, 'pat@example.com')).rejects.toThrow('read-only');
    expect(db.invites).toHaveLength(1);
  });
});
