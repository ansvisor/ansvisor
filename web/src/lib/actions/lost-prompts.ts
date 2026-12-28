'use server';

import { createClient } from '@/lib/supabase/server';
import { dbClient } from '@/lib/supabase/scoped';
import { mentionExcerpt } from '@/lib/mention-match';
import {
  LOST_PERIODS,
  lostWindows,
  parseLostPrompts,
  type LostAnswer,
  type LostAnswers,
  type LostPeriod,
  type LostPrompts,
} from '@/lib/lost-prompts';
import { buildPromptMoves, parseWonPromptIds, type PromptMoves } from '@/lib/prompt-moves';
import { parseRivalLeads, type RivalLead } from '@/lib/rival-leads';
import type { Citation } from '@/types';

/**
 * Visibility › Lost (development plan, item 5). Reads only, as the caller:
 * the list through visibility_lost_period (00598, which checks the brand is
 * theirs), the answers under row-level security.
 */

export interface LostFilters {
  region?: string | null;
  topicId?: string | null;
  /** The pair of windows compared; the week (7 days against 7) unless given. */
  period?: LostPeriod | null;
}

/**
 * The prompts lost on an engine in the period. A database before 00598
 * answers with the week whatever the period (visibility_lost_prompts). Null
 * with neither function (PGRST202) or for a brand the caller can't see.
 */
export async function getLostPrompts(
  brandId: string,
  filters: LostFilters = {},
): Promise<LostPrompts | null> {
  const supabase = await dbClient();
  const period: LostPeriod =
    filters.period && LOST_PERIODS.includes(filters.period) ? filters.period : 'week';
  const args = {
    p_brand_id: brandId,
    p_region: filters.region || undefined,
    p_topic_id: filters.topicId || undefined,
  };
  let { data, error } = await supabase.rpc('visibility_lost_period', { ...args, p_period: period });
  if (error?.code === 'PGRST202') {
    ({ data, error } = await supabase.rpc('visibility_lost_prompts', args));
  }
  if (error?.code === 'PGRST202') return null;
  if (error) throw new Error(error.message);
  return parseLostPrompts(data);
}

/**
 * Tracked Prompts › Performance › Lost and Won: the prompts lost over the
 * period (the ones Visibility › Lost lists) and those won
 * (visibility_won_period, 00649). Either list is empty when it can't be read
 * (a database before 00649, or a failed read), so the menu still opens.
 */
export async function getPromptMoves(
  brandId: string,
  filters: { period: LostPeriod; region?: string | null },
): Promise<PromptMoves> {
  const period: LostPeriod = LOST_PERIODS.includes(filters.period) ? filters.period : 'week';
  const supabase = await dbClient();
  const [lost, won] = await Promise.all([
    getLostPrompts(brandId, { period, region: filters.region }).catch(() => null),
    supabase
      .rpc('visibility_won_period', {
        p_brand_id: brandId,
        p_period: period,
        p_region: filters.region || undefined,
      })
      .then(
        ({ data, error }) => (error ? null : parseWonPromptIds(data)),
        () => null,
      ),
  ]);
  return buildPromptMoves(period, lost, won);
}

/**
 * Tracked Prompts › Competitor: the prompts each tracked competitor is ahead
 * on over the table's UTC days (rival_leads_daily, 00766), one platform's or
 * every platform's. Null for a brand the caller can't see, and on a database
 * before 00766 (PGRST202).
 */
export async function getRivalLeads(
  brandId: string,
  window: { from: string; to?: string; region?: string | null; platform?: string | null },
): Promise<RivalLead[] | null> {
  const supabase = await dbClient();
  const { data, error } = await supabase.rpc('rival_leads_daily', {
    p_brand_id: brandId,
    p_day_from: new Date(window.from).toISOString().slice(0, 10),
    p_day_to: (window.to ? new Date(window.to) : new Date()).toISOString().slice(0, 10),
    p_region: window.region || undefined,
    p_platform: window.platform || undefined,
  });
  if (error?.code === 'PGRST202') return null;
  if (error) throw new Error(error.message);
  return parseRivalLeads(data);
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const PLATFORM = /^[a-z0-9-]{1,40}$/;

export interface LostCellRef {
  promptId: string;
  platform: string;
  /** The latest window's last day the list was read for. */
  asOf: string;
  /** The window length in days: 1, 7 (unless given) or 30. */
  days?: number;
  region?: string | null;
  /** The competitor that took the brand's place: this week's passage is cut around its name. */
  rivalName?: string | null;
}

type AnswerRow = {
  id: string;
  response: string | null;
  citations: unknown;
  created_at: string;
  mention_position: number | null;
};

const ANSWER_COLUMNS = 'id, response, citations, created_at, mention_position';

async function brandTerms(brandId: string): Promise<string[]> {
  const supabase = await createClient();
  const { data } = await supabase
    .from('brands')
    .select('name, brand_domains(domain)')
    .eq('id', brandId)
    .maybeSingle();
  const row = data as { name?: string; brand_domains?: { domain?: string }[] } | null;
  return [row?.name ?? '', ...(row?.brand_domains ?? []).map((d) => d.domain ?? '')].filter(
    Boolean,
  );
}

/**
 * A lost cell's two answers, side by side: the earlier window's newest that
 * named the brand, and the latest window's newest. Each is cut to the passage
 * around the brand's name (the latest's around the competitor's, when the
 * brand is gone from it), with its place and cited pages. Null for a bad
 * reference.
 */
export async function getLostAnswers(
  brandId: string,
  cell: LostCellRef,
): Promise<LostAnswers | null> {
  if (
    !UUID.test(cell.promptId) ||
    !PLATFORM.test(cell.platform) ||
    !DAY.test(cell.asOf) ||
    Number.isNaN(Date.parse(cell.asOf)) ||
    (cell.days !== undefined && ![1, 7, 30].includes(cell.days))
  ) {
    return null;
  }
  const weeks = lostWindows(cell.asOf, cell.days ?? 7);
  const supabase = await createClient();
  const answer = (from: string, to: string, named: boolean) => {
    let query = supabase
      .from('prompt_results')
      .select(ANSWER_COLUMNS)
      .eq('brand_id', brandId)
      .eq('prompt_id', cell.promptId)
      .eq('platform', cell.platform)
      .gte('created_at', `${from}T00:00:00Z`)
      .lte('created_at', `${to}T23:59:59.999Z`);
    if (cell.region) query = query.eq('region', cell.region);
    if (named) query = query.gt('mention_count', 0);
    return query.order('created_at', { ascending: false }).limit(1).maybeSingle();
  };
  const [before, now, terms] = await Promise.all([
    answer(weeks.before.from, weeks.before.to, true),
    answer(weeks.now.from, weeks.now.to, false),
    brandTerms(brandId),
  ]);
  if (before.error) throw new Error(before.error.message);
  if (now.error) throw new Error(now.error.message);

  const shape = (row: AnswerRow | null, around: string[]): LostAnswer | null =>
    row
      ? {
          id: row.id,
          createdAt: row.created_at,
          excerpt: mentionExcerpt(row.response ?? '', around),
          position: typeof row.mention_position === 'number' ? row.mention_position : null,
          citations: Array.isArray(row.citations) ? (row.citations as Citation[]) : [],
        }
      : null;

  const nowRow = now.data as AnswerRow | null;
  const brandNamed = !!nowRow && typeof nowRow.mention_position === 'number';
  const rival = cell.rivalName?.trim();
  return {
    before: shape(before.data as AnswerRow | null, terms),
    now: shape(nowRow, brandNamed || !rival ? terms : [rival]),
    brandTerms: terms,
  };
}
