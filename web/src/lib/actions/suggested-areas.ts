'use server';

import { createClient } from '@/lib/supabase/server';
import { getAuditOpportunities } from '@/lib/actions/audits';
import {
  AREA_CARD_ROWS,
  type AreaCard,
  type AuditInboxPage,
} from '@/lib/action-center/suggested-areas';

/** Content opportunities still to decide on: suggested or looked at, not sent. */
const WAITING_OPPORTUNITY = ['new', 'reviewed'];

/**
 * The Audit inbox's pages for the Board's Audit card (lib/action-center/
 * suggested-areas.ts auditCard filters and orders them with the brand's
 * actions). Read only: as the person, through the API's own check.
 */
export async function getAuditInboxPages(brandId: string): Promise<AuditInboxPage[]> {
  const inbox = await getAuditOpportunities(brandId);
  return inbox.opportunities.map((page) => ({
    key: page.key,
    url: page.url,
    path: page.path,
    priority: page.priority,
    running: page.running,
    lastAudit: page.lastAudit ? { auditId: page.lastAudit.auditId } : null,
  }));
}

/**
 * The Board's Content card: the brand's content opportunities still new or
 * reviewed (not sent, done, dismissed or archived), highest score first.
 * Read as the signed-in person (RLS).
 */
export async function getContentAreaCard(brandId: string): Promise<AreaCard> {
  const supabase = await createClient();
  const { data, error, count } = await supabase
    .from('content_opportunities')
    .select('id, title, opportunity_score', { count: 'exact' })
    .eq('brand_id', brandId)
    .in('status', WAITING_OPPORTUNITY)
    .order('opportunity_score', { ascending: false, nullsFirst: false })
    .order('created_at', { ascending: false })
    .limit(AREA_CARD_ROWS);
  if (error) throw new Error(error.message);
  return {
    count: count ?? data?.length ?? 0,
    rows: (data ?? []).map((row) => ({
      id: row.id,
      label: row.title,
      priority: row.opportunity_score === null ? null : Math.round(Number(row.opportunity_score)),
      href: `/dashboard/content?opportunity=${row.id}`,
    })),
    href: '/dashboard/content',
  };
}

/**
 * The Board's Prompts card: tracked prompts marked To do on Prompts' own
 * board, then new prompt suggestions not yet expired, the newest first.
 * Read as the signed-in person (RLS).
 */
export async function getPromptsAreaCard(brandId: string): Promise<AreaCard> {
  const supabase = await createClient();
  const [todo, ideas] = await Promise.all([
    supabase
      .from('prompts')
      .select('id, text, prompt_sets!inner(brand_id)', { count: 'exact' })
      .eq('prompt_sets.brand_id', brandId)
      .eq('is_active', true)
      .eq('work_status', 'todo')
      .order('created_at', { ascending: false })
      .limit(AREA_CARD_ROWS),
    supabase
      .from('prompt_suggestions')
      .select('id, suggested_text', { count: 'exact' })
      .eq('brand_id', brandId)
      .eq('status', 'new')
      .gt('expires_at', new Date().toISOString())
      .order('generated_at', { ascending: false })
      .limit(AREA_CARD_ROWS),
  ]);
  if (todo.error) throw new Error(todo.error.message);
  if (ideas.error) throw new Error(ideas.error.message);
  const rows = [
    ...(todo.data ?? []).map((row) => ({
      id: row.id,
      label: row.text,
      priority: null,
      kind: 'todo' as const,
      href: '/dashboard/prompts/tracked?layout=board',
    })),
    ...(ideas.data ?? []).map((row) => ({
      id: row.id,
      label: row.suggested_text,
      priority: null,
      kind: 'suggestion' as const,
      href: '/dashboard/prompts/suggestions',
    })),
  ].slice(0, AREA_CARD_ROWS);
  return {
    count: (todo.count ?? todo.data?.length ?? 0) + (ideas.count ?? ideas.data?.length ?? 0),
    rows,
    href:
      (todo.count ?? 0) > 0
        ? '/dashboard/prompts/tracked?layout=board'
        : '/dashboard/prompts/suggestions',
  };
}
