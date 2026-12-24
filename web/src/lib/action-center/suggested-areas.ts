import type { ActionItem } from '@/lib/actions/action-center';

/**
 * The Board's area cards in Suggested (unified work, PR 4): one card each for
 * Site Audit, Content and Prompts, holding the work waiting there that no one
 * has sent to the Action Center yet. Read fresh with the Board, so a card
 * changes as its area does; a row opens the item in its own area, where it is
 * sent as before.
 */

export const SUGGESTED_AREAS = ['audit', 'content', 'prompts'] as const;
export type SuggestedArea = (typeof SUGGESTED_AREAS)[number];

/** The rows a card shows before "Show all". */
export const AREA_CARD_ROWS = 3;

export interface AreaRow {
  id: string;
  /** What the row names: a page's path, an opportunity's title, a prompt. */
  label: string;
  /** 0–100 where the area scores it; null when it doesn't. */
  priority: number | null;
  /** Prompts only: a tracked prompt marked To do, or a new suggestion. */
  kind?: 'todo' | 'suggestion';
  /** Where the row opens. */
  href: string;
}

export interface AreaCard {
  /** Every waiting item, more than the rows shown. */
  count: number;
  rows: AreaRow[];
  /** Where the card's "Open …" goes. */
  href: string;
}

/** Each area's card; null when it couldn't be read, so that card isn't shown. */
export type SuggestedAreaCards = Record<SuggestedArea, AreaCard | null>;

/** A page from the Audit Opportunities inbox (getAuditOpportunities), as the card reads it. */
export interface AuditInboxPage {
  key: string;
  url: string | null;
  path: string;
  priority: number;
  running: boolean;
  lastAudit: { auditId: string } | null;
}

/** Pages with an open Audit action (kind `audit_page`): sent already, so not waiting. */
export function sentAuditUrls(actions: readonly Pick<ActionItem, 'kind' | 'status' | 'payload'>[]) {
  const urls = new Set<string>();
  for (const action of actions) {
    if (action.kind !== 'audit_page') continue;
    if (action.status === 'completed' || action.status === 'dismissed') continue;
    const url = action.payload?.url;
    if (typeof url === 'string') urls.add(url);
  }
  return urls;
}

/**
 * The Audit card from the Opportunities inbox: single pages (not template
 * rows), not being audited now and not sent already, highest priority first.
 */
export function auditCard(pages: readonly AuditInboxPage[], sent: ReadonlySet<string>): AreaCard {
  const waiting = pages
    .filter((page) => page.url !== null && !page.running && !sent.has(page.url))
    .sort((a, b) => b.priority - a.priority);
  return {
    count: waiting.length,
    rows: waiting.slice(0, AREA_CARD_ROWS).map((page) => ({
      id: page.key,
      label: page.path,
      priority: Math.round(page.priority),
      href: page.lastAudit ? `/dashboard/audit/${page.lastAudit.auditId}` : '/dashboard/audit',
    })),
    href: '/dashboard/audit',
  };
}

/** What the Board reads for its area cards, each null when it couldn't be read. */
export interface AreaReads {
  audit: AuditInboxPage[] | null;
  content: AreaCard | null;
  prompts: AreaCard | null;
}

/** The three cards from their reads and the brand's actions (the Audit card leaves out pages sent). */
export function buildAreaCards(
  reads: AreaReads,
  actions: readonly Pick<ActionItem, 'kind' | 'status' | 'payload'>[],
): SuggestedAreaCards {
  return {
    audit: reads.audit ? auditCard(reads.audit, sentAuditUrls(actions)) : null,
    content: reads.content,
    prompts: reads.prompts,
  };
}
