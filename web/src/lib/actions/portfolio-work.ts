'use server';

import { z } from 'zod';
import { dbClient } from '@/lib/supabase/scoped';
import { OPEN_ACTION_STATUSES, type ActionStatus } from '@/lib/action-center/registry';
import { SENT_BY_A_PERSON } from '@/lib/action-center/board';
import {
  isMeasuredOutcome,
  workRow,
  type PortfolioWorkBrand,
  type WorkCounts,
} from '@/lib/portfolio-work';

/**
 * Portfolio › Work (unified work, PR 7): each of the account's brands with
 * its work counted as its own Actions counts it, read as the person
 * (row-level security), so only the brands they may see. Reads only.
 *
 * A brand whose counts can't be read is marked failed; the others show.
 */

type Client = Awaited<ReturnType<typeof dbClient>>;

/** Brands read at once: each takes seven small reads. */
const AT_ONCE = 4;

/** Completed actions a brand's month reads, for who did them and what was measured. */
const MONTH_MAX = 500;

/** Ids an `in` filter takes at once. */
const ID_CHUNK = 100;

const input = z.object({
  from: z.iso.datetime({ offset: true }),
  to: z.iso.datetime({ offset: true }),
  today: z.iso.date(),
});

interface BrandRow {
  id: string;
  name: string;
  logo_url: string | null;
  is_demo: boolean | null;
  client_group: string | null;
  owner_id: string | null;
  brand_domains: { domain: string; is_primary: boolean | null }[] | null;
}

function actionsOf(supabase: Client, brandId: string) {
  return supabase
    .from('actions')
    .select('id', { count: 'exact', head: true })
    .eq('brand_id', brandId)
    .is('deleted_at', null);
}

async function counted(query: PromiseLike<{ count: number | null; error: unknown }>) {
  const { count, error } = await query;
  if (error) throw error;
  return count ?? 0;
}

/** Open actions with a task waiting for someone's approval. */
async function inReview(supabase: Client, brandId: string): Promise<number> {
  const { data, error } = await supabase
    .from('action_tasks')
    .select('action_id, actions!action_tasks_action_id_fkey!inner(brand_id, status, deleted_at)')
    .eq('status', 'waiting_approval')
    .eq('actions.brand_id', brandId)
    .in('actions.status', [...OPEN_ACTION_STATUSES] as ActionStatus[])
    .is('actions.deleted_at', null);
  if (error) throw error;
  return new Set(((data ?? []) as { action_id: string }[]).map((row) => row.action_id)).size;
}

/** This month's completed actions: how many, how many an agent shipped, how many were measured. */
async function month(supabase: Client, brandId: string, from: string, to: string) {
  const { data, error } = await supabase
    .from('actions')
    .select('id, outcome')
    .eq('brand_id', brandId)
    .eq('status', 'completed')
    .is('deleted_at', null)
    .gte('completed_at', from)
    .lte('completed_at', to)
    .limit(MONTH_MAX);
  if (error) throw error;
  const rows = (data ?? []) as { id: string; outcome: string | null }[];
  const ids = rows.map((row) => row.id);
  const byAgents = new Set<string>();
  for (let i = 0; i < ids.length; i += ID_CHUNK) {
    const ships = await supabase
      .from('ship_events')
      .select('action_id')
      .eq('brand_id', brandId)
      .eq('execution_mode', 'automated')
      .in('action_id', ids.slice(i, i + ID_CHUNK));
    if (ships.error) throw ships.error;
    for (const row of (ships.data ?? []) as { action_id: string | null }[]) {
      if (row.action_id) byAgents.add(row.action_id);
    }
  }
  return {
    done: rows.length,
    byAgents: byAgents.size,
    measured: rows.filter((row) => isMeasuredOutcome(row.outcome)).length,
  };
}

async function brandCounts(
  supabase: Client,
  brandId: string,
  range: { from: string; to: string; today: string },
): Promise<WorkCounts> {
  const personSent = `(${SENT_BY_A_PERSON.join(',')})`;
  const [newTotal, suggested, inProgress, stuck, review, done] = await Promise.all([
    counted(actionsOf(supabase, brandId).eq('status', 'new')),
    counted(
      actionsOf(supabase, brandId)
        .eq('status', 'new')
        .is('accepted_at', null)
        .is('assignee_id', null)
        .not('kind', 'in', personSent),
    ),
    counted(actionsOf(supabase, brandId).in('status', ['in_progress', 'on_hold'])),
    counted(
      actionsOf(supabase, brandId)
        .in('status', [...OPEN_ACTION_STATUSES] as ActionStatus[])
        .or(`stale_at.not.is.null,due_date.lt.${range.today}`),
    ),
    inReview(supabase, brandId),
    month(supabase, brandId, range.from, range.to),
  ]);
  return { newTotal, suggested, inProgress, stuck, inReview: review, ...done };
}

/**
 * The account's brands the person may see, the demo brand left out, with
 * their work: the month is the browser's (`from` → `to`), `today` its date.
 */
export async function getPortfolioWork(range: {
  from: string;
  to: string;
  today: string;
}): Promise<PortfolioWorkBrand[]> {
  const parsed = input.parse(range);
  const supabase = await dbClient();
  // The person's own organization, as Portfolio reads it.
  const { data: profile, error: profileError } = await supabase
    .from('profiles')
    .select('organization_id')
    .single();
  if (profileError) throw new Error(profileError.message);
  const orgId = profile?.organization_id as string | undefined;
  if (!orgId) return [];
  const { data, error } = await supabase
    .from('brands')
    .select(
      'id, name, logo_url, is_demo, client_group, owner_id, brand_domains(domain, is_primary)',
    )
    .eq('organization_id', orgId)
    .order('name');
  if (error) throw new Error(error.message);
  const brands = ((data ?? []) as unknown as BrandRow[]).filter((brand) => !brand.is_demo);

  const one = async (brand: BrandRow): Promise<PortfolioWorkBrand> => {
    const domains = brand.brand_domains ?? [];
    const base = {
      id: brand.id,
      name: brand.name,
      domain: (domains.find((d) => d.is_primary) ?? domains[0])?.domain ?? null,
      logoUrl: brand.logo_url,
      clientGroup: brand.client_group ?? null,
      ownerId: brand.owner_id ?? null,
    };
    try {
      return workRow(base, await brandCounts(supabase, brand.id, parsed));
    } catch (err) {
      console.error('[portfolio-work] brand read failed', brand.id, err);
      return workRow(base, null);
    }
  };

  const out: PortfolioWorkBrand[] = [];
  for (let i = 0; i < brands.length; i += AT_ONCE) {
    out.push(...(await Promise.all(brands.slice(i, i + AT_ONCE).map(one))));
  }
  return out;
}
