// @vitest-environment node
import { describe, expect, it } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import { hashShareToken, isShareToken, newShareToken, readSharedReport } from './share-link';
import { isShareLinkDays, shareLinkExpiry } from './share-link-days';

/**
 * Report share links (00599): the token, kept only as its hash, and the
 * report a link opens — none for a link unknown, turned off or past its date.
 */

const NOW = new Date('2026-12-10T09:00:00Z');
const REPORT = {
  id: 'r1',
  brand_id: 'b1',
  title: 'Weekly',
  template: 'weekly_visibility',
  date_from: '2026-12-01',
  date_to: '2026-12-07',
  payload: { brandName: 'Acme', summaryText: 'Up.' },
  created_at: '2026-12-08T10:00:00Z',
};

function fakeDb(rows: Record<string, Record<string, unknown> | null>) {
  const asked: { table: string; filters: [string, unknown][] }[] = [];
  const db = {
    from: (table: string) => {
      const entry = { table, filters: [] as [string, unknown][] };
      asked.push(entry);
      const chain = {
        select: () => chain,
        eq: (column: string, value: unknown) => {
          entry.filters.push([column, value]);
          return chain;
        },
        maybeSingle: async () => ({ data: rows[table] ?? null, error: null }),
      };
      return chain;
    },
  };
  return { db: db as unknown as SupabaseClient, asked };
}

describe('share tokens', () => {
  it('makes 32-character URL-safe tokens and keeps only their SHA-256', () => {
    const token = newShareToken();
    expect(isShareToken(token)).toBe(true);
    expect(newShareToken()).not.toBe(token);
    expect(hashShareToken(token)).toMatch(/^[0-9a-f]{64}$/);
    expect(hashShareToken(token)).not.toContain(token);
  });

  it('refuses anything not shaped like a token', () => {
    for (const bad of ['', 'short', 'a'.repeat(31), `${'a'.repeat(31)}/`, 'a'.repeat(33)]) {
      expect(isShareToken(bad)).toBe(false);
    }
  });

  it('lasts 7, 30 or 90 days', () => {
    expect([7, 30, 90].every(isShareLinkDays)).toBe(true);
    expect([0, 1, 365, '30', null].some(isShareLinkDays)).toBe(false);
    expect(shareLinkExpiry(30, NOW).toISOString()).toBe('2027-01-09T09:00:00.000Z');
  });
});

describe('readSharedReport', () => {
  const token = 'A'.repeat(32);
  const live = { report_id: 'r1', expires_at: '2026-12-20T00:00:00Z', revoked_at: null };

  it('opens the report a live link points to, with its workspace', async () => {
    const { db, asked } = fakeDb({
      report_share_links: live,
      reports: REPORT,
      brands: { organization_id: 'org1' },
    });
    const shared = await readSharedReport(token, { db, now: NOW });
    expect(shared).toMatchObject({
      organizationId: 'org1',
      report: { id: 'r1', brandId: 'b1', title: 'Weekly', dateFrom: '2026-12-01' },
    });
    // The link is found by the token's hash, never the token itself.
    expect(asked[0].filters).toEqual([['token_hash', hashShareToken(token)]]);
    expect(asked[1].filters).toEqual([['id', 'r1']]);
  });

  it('opens nothing for a link turned off, past its date or unknown', async () => {
    for (const link of [
      { ...live, revoked_at: '2026-12-09T00:00:00Z' },
      { ...live, expires_at: '2026-12-10T09:00:00Z' },
      null,
    ]) {
      const { db } = fakeDb({ report_share_links: link, reports: REPORT, brands: {} });
      expect(await readSharedReport(token, { db, now: NOW })).toBeNull();
    }
  });

  it('opens nothing once the report is gone', async () => {
    const { db } = fakeDb({ report_share_links: live, reports: null });
    expect(await readSharedReport(token, { db, now: NOW })).toBeNull();
  });

  it('never looks up a token not shaped like ours', async () => {
    const { db, asked } = fakeDb({ report_share_links: live });
    expect(await readSharedReport('nope', { db, now: NOW })).toBeNull();
    expect(asked).toHaveLength(0);
  });
});
