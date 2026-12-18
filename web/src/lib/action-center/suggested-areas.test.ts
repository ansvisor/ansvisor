import { describe, expect, it } from 'vitest';
import type { ActionItem } from '@/lib/actions/action-center';
import { auditCard, buildAreaCards, sentAuditUrls, type AuditInboxPage } from './suggested-areas';

const page = (url: string | null, priority: number, extra: Partial<AuditInboxPage> = {}) => ({
  key: url ?? 'tpl',
  url,
  path: url ? new URL(url).pathname : '/blog/*',
  priority,
  running: false,
  lastAudit: null,
  ...extra,
});

describe('sentAuditUrls', () => {
  it('reads the pages of open Audit actions only', () => {
    const actions = [
      { kind: 'audit_page', status: 'new', payload: { url: 'https://a.co/x' } },
      { kind: 'audit_page', status: 'completed', payload: { url: 'https://a.co/done' } },
      { kind: 'content_draft', status: 'new', payload: { url: 'https://a.co/y' } },
    ] as Pick<ActionItem, 'kind' | 'status' | 'payload'>[];
    expect([...sentAuditUrls(actions)]).toEqual(['https://a.co/x']);
  });
});

describe('auditCard', () => {
  it('keeps waiting single pages, highest priority first, and leaves out the rest', () => {
    const card = auditCard(
      [
        page('https://a.co/low', 20),
        page('https://a.co/high', 81.6, { lastAudit: { auditId: 'au1' } }),
        page(null, 99),
        page('https://a.co/running', 90, { running: true }),
        page('https://a.co/sent', 95),
        page('https://a.co/mid', 50),
        page('https://a.co/last', 10),
      ],
      new Set(['https://a.co/sent']),
    );
    expect(card.count).toBe(4);
    expect(card.rows.map((row) => [row.label, row.priority, row.href])).toEqual([
      ['/high', 82, '/dashboard/audit/au1'],
      ['/mid', 50, '/dashboard/audit'],
      ['/low', 20, '/dashboard/audit'],
    ]);
  });
});

describe('buildAreaCards', () => {
  it('leaves out a card whose read failed and the pages sent already', () => {
    const content = { count: 0, rows: [], href: '/dashboard/content' };
    const cards = buildAreaCards(
      { audit: [page('https://a.co/x', 40), page('https://a.co/y', 30)], content, prompts: null },
      [{ kind: 'audit_page', status: 'in_progress', payload: { url: 'https://a.co/x' } }] as Pick<
        ActionItem,
        'kind' | 'status' | 'payload'
      >[],
    );
    expect(cards.audit?.rows.map((row) => row.label)).toEqual(['/y']);
    expect(cards.content).toBe(content);
    expect(cards.prompts).toBeNull();
  });
});
