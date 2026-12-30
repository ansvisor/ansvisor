// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { FakeSupabase } from '@/lib/chat/testing/fake-supabase';
import type { McpAuthContext } from '@/lib/mcp-auth';

/** The team's notes for Chat (#4234): the caller's own brand only, the asked days only, no names. */

vi.mock('@/lib/supabase/admin', async () => ({
  supabaseAdmin: (await import('@/lib/chat/testing/fake-supabase')).createFakeSupabase(),
}));

const { supabaseAdmin } = await import('@/lib/supabase/admin');
const db = supabaseAdmin as unknown as FakeSupabase;
const { TEAM_NOTES_RULE, teamNotesFor } = await import('./brand-notes');

const BRAND = '11111111-1111-4111-8111-111111111111';
const THEIRS = '22222222-2222-4222-8222-222222222222';
const auth: McpAuthContext = {
  userId: 'user-1',
  email: 'ada@acme.example',
  organizationId: 'org-1',
  role: 'analyst',
  apiKeyId: 'agent-internal',
  brandAccess: 'all',
};
const DAYS = { from: '2026-12-01', to: '2026-12-30' };
const row = (id: string, brand: string, org: string, day: string, body = '') => ({
  id,
  brand_id: brand,
  organization_id: org,
  day,
  title: `Note ${id}`,
  body,
  created_by: 'user-9',
});

beforeEach(() => {
  Object.assign(db.tables, {
    brands: [
      { id: BRAND, organization_id: 'org-1', name: 'Acme' },
      { id: THEIRS, organization_id: 'org-2', name: 'Theirs' },
    ],
    brand_notes: [
      row('1', BRAND, 'org-1', '2026-12-16', 'Moved'),
      row('2', BRAND, 'org-1', '2026-12-20'),
      row('3', BRAND, 'org-1', '2026-11-30'),
      row('4', THEIRS, 'org-2', '2026-12-16'),
    ],
  });
});

describe('teamNotesFor', () => {
  it('gives the days’ notes, latest first, with the rule and no author', async () => {
    await expect(teamNotesFor(auth, BRAND, DAYS)).resolves.toEqual({
      rule: TEAM_NOTES_RULE,
      notes: [
        { day: '2026-12-20', title: 'Note 2' },
        { day: '2026-12-16', title: 'Note 1', details: 'Moved' },
      ],
    });
  });

  it('gives nothing for another workspace’s brand, or without notes', async () => {
    await expect(teamNotesFor(auth, THEIRS, DAYS)).resolves.toBeNull();
    await expect(
      teamNotesFor(auth, BRAND, { from: '2026-10-01', to: '2026-10-31' }),
    ).resolves.toBeNull();
  });
});
