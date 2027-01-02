import { MISSING_TABLE, type signedIn } from '@/lib/brand-marks';
import { citedTitle } from '@/lib/citations/normalize';
import { CREATOR_DOMAINS, type CreatorChannelId } from '@/lib/creators/address';
import {
  groupCreators,
  isBrandAccount,
  rankDay,
  shiftDay,
  type CreatorUrlRow,
} from '@/lib/creators/group';
import { videoChannels } from '@/lib/creators/youtube-channels';
import { dbClient } from '@/lib/supabase/scoped';
import { cachedVisibilityRead } from '@/lib/visibility-cache';

/**
 * The Influencers page's reads, apart from its server actions: the page reads
 * them as the signed-in person, and the pre-warm after a tracking run
 * (visibility-cache/prewarm.ts) as the service role, so both look up the same
 * stored counts. Not a server action on purpose: whoever calls these has
 * already settled that the caller may open the brand.
 */

export const WINDOW_DAYS = 30;
/** The most cited creators the page lists. */
const LIST_MAX = 300;
export const FOLLOWED_MAX = 500;

export type Client = Awaited<ReturnType<typeof signedIn>>['supabase'];

export interface StoredCreator {
  creator_key: string;
  channel: string;
  label: string;
  url: string;
  followed: boolean;
  stage: string;
  live_on: string | null;
  note: string;
  joined_to: string | null;
}

export interface StatsRow {
  answers: number;
  named: number;
  prompts: number;
  models: string[];
  topic: string | null;
  rivals: Record<string, number>;
  prompt_list: Array<{
    id: string;
    text: string;
    answers: number;
    named: number;
    models: string[];
  }>;
}

export const today = () => new Date().toISOString().slice(0, 10);

/** Days without an answer after which the window ends with the last one. */
const QUIET_DAYS = 3;

/** The day the window ends: today, or the last day with an answer for a brand whose tracking is off. */
export async function lastDay(supabase: Client, brandId: string): Promise<string> {
  const now = today();
  const { data } = await supabase
    .from('citation_result_daily')
    .select('day')
    .eq('brand_id', brandId)
    .order('day', { ascending: false })
    .limit(1);
  const last = data?.[0]?.day;
  return last && last < shiftDay(now, -QUIET_DAYS) ? last : now;
}

export async function storedCreators(supabase: Client, brandId: string): Promise<StoredCreator[]> {
  const { data, error } = await supabase
    .from('brand_creators')
    .select('creator_key, channel, label, url, followed, stage, live_on, note, joined_to')
    .eq('brand_id', brandId)
    .order('creator_key', { ascending: true })
    .limit(FOLLOWED_MAX * 2);
  if (error) {
    if (MISSING_TABLE.has(error.code)) return [];
    throw new Error(error.message);
  }
  return data ?? [];
}

export const joins = (stored: StoredCreator[]) =>
  new Map(stored.flatMap((s) => (s.joined_to ? [[s.creator_key, s.joined_to] as const] : [])));

export async function citedRows(
  supabase: Client,
  brandId: string,
  domains: string[],
  from: string,
  previousFrom: string,
  day: string,
): Promise<CreatorUrlRow[]> {
  const { data, error } = await supabase.rpc('citation_creator_urls', {
    p_brand_id: brandId,
    p_day_from: from,
    p_day_to: day,
    p_previous_from: previousFrom,
    p_rank_to: rankDay(day),
    p_domains: domains,
  });
  // Before 00838 there is nobody to list.
  if (error?.code === 'PGRST202') return [];
  if (error) throw new Error(error.message);
  return ((data ?? []) as unknown as CreatorUrlRow[]).map((row) => ({
    ...row,
    title: citedTitle(row.url, row.title),
  }));
}

export async function statsOf(
  supabase: Client,
  brandId: string,
  groups: Record<string, number[]>,
  from: string,
  /** The first day left out. */
  to: string,
  withPrompts: boolean,
): Promise<Record<string, StatsRow>> {
  if (Object.keys(groups).length === 0) return {};
  const { data, error } = await supabase.rpc('citation_creator_stats', {
    p_brand_id: brandId,
    p_date_from: `${from}T00:00:00Z`,
    p_date_to: `${to}T00:00:00Z`,
    p_groups: groups,
    p_with_prompts: withPrompts,
  });
  if (error) throw new Error(error.message);
  return (data ?? {}) as unknown as Record<string, StatsRow>;
}

export async function brandNames(supabase: Client, brandId: string) {
  const [{ data: brand }, { data: rivals }] = await Promise.all([
    supabase.from('brands').select('name, aliases').eq('id', brandId).maybeSingle(),
    supabase.from('competitors').select('id, name').eq('brand_id', brandId),
  ]);
  return {
    own: [brand?.name ?? '', ...(brand?.aliases ?? [])].filter(Boolean),
    rivals: new Map((rivals ?? []).map((r) => [r.id as string, (r.name ?? '').trim()])),
  };
}

/** The most cited people and communities, those the team follows, and their counts. */
export async function readCreatorList(supabase: Client, brandId: string) {
  const day = await lastDay(supabase, brandId);
  const from = shiftDay(day, 1 - WINDOW_DAYS);
  const [rows, stored, names] = await Promise.all([
    // The two counts go through the answers of 60 days, which move once a
    // night: kept until they do, like the Visibility pages' (its module says
    // how the brand's access is checked first).
    cachedVisibilityRead({
      read: 'creatorUrls',
      brandId,
      key: [CREATOR_DOMAINS, day],
      compute: async () =>
        citedRows(
          (await dbClient()) as Client,
          brandId,
          CREATOR_DOMAINS,
          from,
          shiftDay(from, -WINDOW_DAYS),
          day,
        ),
      storable: (read) => read.length > 0,
    }),
    storedCreators(supabase, brandId),
    brandNames(supabase, brandId),
  ]);
  const { videos, waiting } = await videoChannels(
    rows.filter((row) => row.answers > 0).map((row) => row.url),
    { ask: true },
  );

  const byKey = new Map(stored.map((s) => [s.creator_key, s]));
  const accounts = [...names.own, ...names.rivals.values()];
  const groups = groupCreators(rows, videos, joins(stored)).filter(
    (g) => byKey.get(g.key)?.followed || !isBrandAccount(g, accounts),
  );
  const listed = groups.filter(
    (g, i) => (i < LIST_MAX && g.answers > 0) || byKey.get(g.key)?.followed,
  );

  // A platform's own count, each answer once however many of its people it cites.
  const perChannel = new Map<CreatorChannelId, { ids: number[]; ranked: number }>();
  for (const g of groups) {
    const entry = perChannel.get(g.channel) ?? { ids: [], ranked: 0 };
    entry.ids.push(...g.urlIds);
    entry.ranked += g.ranked;
    perChannel.set(g.channel, entry);
  }
  const counted = Object.fromEntries([
    ...listed.map((g) => [g.key, g.urlIds] as const),
    ...[...perChannel].map(([channel, { ids }]) => [`=${channel}`, ids] as const),
  ]);
  const stats = await cachedVisibilityRead({
    read: 'creatorStats',
    brandId,
    key: [counted, day],
    compute: async () =>
      statsOf((await dbClient()) as Client, brandId, counted, from, shiftDay(day, 1), false),
  });

  return { rows, stored, names, waiting, byKey, listed, perChannel, stats };
}
