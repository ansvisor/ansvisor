'use server';

import { z } from 'zod';
import { brandInput, EDITORS, editableBrand, MISSING_TABLE, signedIn } from '@/lib/brand-marks';
import { citedTitle } from '@/lib/citations/normalize';
import {
  channelOfKey,
  channelOfUrl,
  CREATOR_DOMAINS,
  creatorChannelDomains,
  creatorChannelName,
  type CreatorChannelId,
  type CreatorKind,
} from '@/lib/creators/address';
import {
  compareSamePrompts,
  CREATOR_STAGES,
  creatorTrend,
  groupCreators,
  isBrandAccount,
  kindOfKey,
  rankDay,
  RESULT_DAYS,
  shiftDay,
  splitChannels,
  stagesOf,
  tellsBrand,
  type ChannelCount,
  type CreatorGroup,
  type CreatorItem,
  type CreatorStage,
  type CreatorUrlRow,
} from '@/lib/creators/group';
import { videoChannels } from '@/lib/creators/youtube-channels';
import { isCloud } from '@/config/plans';
import { choiceFor, choicesFromRows } from '@/lib/notification-preferences';
import { assertWritable } from '@/lib/subscription-guard';
import { dbClient } from '@/lib/supabase/scoped';
import { cachedVisibilityRead } from '@/lib/visibility-cache';

/**
 * Influencers (00838): the people and communities AI answers cite, read from
 * the brand's stored citations as the signed-in person; the functions check
 * the brand is theirs. No model and no paid provider: YouTube's public
 * oEmbed answer names a cited video's channel, once per video. Ansvisor
 * sends nothing to anybody: following, stages and notes are the team's own.
 */

const WINDOW_DAYS = 30;
/** The most cited creators the page lists. */
const LIST_MAX = 300;
const FOLLOWED_MAX = 500;
/** Cited pieces and prompts a person's page lists. */
const DETAIL_ITEMS = 50;
const DETAIL_PROMPTS = 200;
/** Published pieces compared at once. */
const RESULTS_MAX = 12;

type Client = Awaited<ReturnType<typeof signedIn>>['supabase'];

export interface CreatorRow {
  key: string;
  channel: CreatorChannelId;
  channelName: string;
  kind: CreatorKind;
  label: string;
  url: string;
  models: string[];
  /** Answers citing them in the last 30 days, and those naming the brand. */
  answers: number;
  named: number;
  prompts: number;
  topic: string | null;
  /** The rivals named most in those answers. */
  rivals: Array<{ name: string; answers: number }>;
  trend: number | 'new' | null;
  /** Answers citing them in the last seven days, and in the seven before. */
  week: number;
  weekBefore: number;
  /** A cited title names the brand. */
  tellsBrand: boolean;
  /** Null when nobody follows them. */
  follow: CreatorFollow | null;
  /** Accounts joined to this one. */
  joined: Array<{ key: string; label: string; channelName: string; url: string }>;
}

export interface CreatorFollow {
  stage: CreatorStage;
  note: string;
  liveOn: string | null;
}

export interface CreatorsPage {
  creators: CreatorRow[];
  channels: { open: ChannelCount[]; more: ChannelCount[]; none: string[] };
  /** Admins and Managers follow and write; everyone else reads. */
  canEdit: boolean;
  /** Videos whose channel isn't known yet: until it is, each counts as one more. */
  naming: number;
  /**
   * Whether the person's Monday summary tells of the followed's new pieces;
   * null where no such e-mail comes (the demo, a free trial).
   */
  monday: boolean | null;
}

interface StoredCreator {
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

interface StatsRow {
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

const today = () => new Date().toISOString().slice(0, 10);

/** Days without an answer after which the window ends with the last one. */
const QUIET_DAYS = 3;

/** The day the window ends: today, or the last day with an answer for a brand whose tracking is off. */
async function lastDay(supabase: Client, brandId: string): Promise<string> {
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

async function storedCreators(supabase: Client, brandId: string): Promise<StoredCreator[]> {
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

const joins = (stored: StoredCreator[]) =>
  new Map(stored.flatMap((s) => (s.joined_to ? [[s.creator_key, s.joined_to] as const] : [])));

async function citedRows(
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

async function statsOf(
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

async function brandNames(supabase: Client, brandId: string) {
  const [{ data: brand }, { data: rivals }] = await Promise.all([
    supabase.from('brands').select('name, aliases').eq('id', brandId).maybeSingle(),
    supabase.from('competitors').select('id, name').eq('brand_id', brandId),
  ]);
  return {
    own: [brand?.name ?? '', ...(brand?.aliases ?? [])].filter(Boolean),
    rivals: new Map((rivals ?? []).map((r) => [r.id as string, (r.name ?? '').trim()])),
  };
}

const stageOf = (value: string): CreatorStage =>
  (CREATOR_STAGES as readonly string[]).includes(value) ? (value as CreatorStage) : 'following';

const followOf = (stored: StoredCreator | undefined): CreatorFollow | null =>
  stored?.followed
    ? { stage: stageOf(stored.stage), note: stored.note, liveOn: stored.live_on }
    : null;

function topRivals(stats: StatsRow | undefined, names: Map<string, string>) {
  return Object.entries(stats?.rivals ?? {})
    .flatMap(([id, answers]) => {
      const name = names.get(id);
      return name ? [{ name, answers: Number(answers) }] : [];
    })
    .sort((a, b) => b.answers - a.answers || a.name.localeCompare(b.name))
    .slice(0, 2);
}

/** The person's creators_week choice for the brand (Settings › Notifications), as CreatorsPage.monday. */
async function mondayChoice(
  supabase: Client,
  brandId: string,
  organizationId: string,
): Promise<boolean | null> {
  const [brand, organization, saved] = await Promise.all([
    supabase.from('brands').select('is_demo').eq('id', brandId).maybeSingle(),
    supabase
      .from('organizations')
      .select('subscription_status')
      .eq('id', organizationId)
      .maybeSingle(),
    // Their own rows only, by the table's policy.
    supabase
      .from('notification_preferences')
      .select('kind, brand_id, frequency')
      .eq('organization_id', organizationId)
      .eq('kind', 'creators_week'),
  ]);
  if (brand.error || brand.data?.is_demo !== false || organization.error || saved.error)
    return null;
  // The weekly summary goes to paying workspaces (server isSubscriptionPaid).
  if (isCloud() && organization.data?.subscription_status !== 'active') return null;
  return choiceFor(choicesFromRows(saved.data ?? []), 'creators_week', brandId) === 'weekly';
}

/** The Influencers page: the most cited people and communities, and those the team follows. */
export async function getCreators(brandId: string): Promise<CreatorsPage> {
  const id = brandInput.parse(brandId);
  const { supabase, role, organizationId } = await signedIn();
  const day = await lastDay(supabase, id);
  const from = shiftDay(day, 1 - WINDOW_DAYS);
  const [rows, stored, names, monday] = await Promise.all([
    // The two counts go through the answers of 60 days, which move once a
    // night: kept until they do, like the Visibility pages' (its module says
    // how the brand's access is checked first).
    cachedVisibilityRead({
      read: 'creatorUrls',
      brandId: id,
      key: [CREATOR_DOMAINS, day],
      compute: async () =>
        citedRows(
          (await dbClient()) as Client,
          id,
          CREATOR_DOMAINS,
          from,
          shiftDay(from, -WINDOW_DAYS),
          day,
        ),
      storable: (read) => read.length > 0,
    }),
    storedCreators(supabase, id),
    brandNames(supabase, id),
    mondayChoice(supabase, id, organizationId),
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
    brandId: id,
    key: [counted, day],
    compute: async () =>
      statsOf((await dbClient()) as Client, id, counted, from, shiftDay(day, 1), false),
  });

  const hasHistory = rows.some((row) => Number(row.previous) > 0);
  const row = (g: CreatorGroup): CreatorRow => {
    const read = stats[g.key];
    return {
      key: g.key,
      channel: g.channel,
      channelName: creatorChannelName(g.channel),
      kind: g.kind,
      label: g.label,
      url: g.url,
      models: read?.models ?? g.models,
      answers: Number(read?.answers ?? 0),
      named: Number(read?.named ?? 0),
      prompts: Number(read?.prompts ?? 0),
      topic: read?.topic ?? null,
      rivals: topRivals(read, names.rivals),
      trend: creatorTrend(g, hasHistory),
      week: g.week,
      weekBefore: g.weekBefore,
      tellsBrand: tellsBrand(g.items, names.own),
      follow: followOf(byKey.get(g.key)),
      joined: joinedTo(stored, g.key),
    };
  };
  const shown = new Set(listed.map((g) => g.key));
  return {
    creators: [
      ...listed.map(row),
      // Followed, and cited by nothing in these days.
      ...stored
        .filter((s) => s.followed && !s.joined_to && !shown.has(s.creator_key))
        .flatMap(quiet),
    ]
      .filter((c) => c.answers > 0 || c.follow)
      .sort((a, b) => b.answers - a.answers || a.label.localeCompare(b.label)),
    channels: splitChannels(
      new Map(
        [...perChannel].map(([channel, { ranked }]) => [
          channel,
          { ranked, answers: Number(stats[`=${channel}`]?.answers ?? 0) },
        ]),
      ),
    ),
    canEdit: EDITORS.has(String(role)),
    naming: waiting,
    monday,
  };

  function quiet(s: StoredCreator): CreatorRow[] {
    const channel = channelOfKey(s.creator_key);
    if (!channel) return [];
    return [
      {
        key: s.creator_key,
        channel,
        channelName: creatorChannelName(channel),
        kind: kindOfKey(s.creator_key),
        label: s.label,
        url: s.url,
        models: [],
        answers: 0,
        named: 0,
        prompts: 0,
        topic: null,
        rivals: [],
        trend: null,
        week: 0,
        weekBefore: 0,
        tellsBrand: false,
        follow: followOf(s),
        joined: joinedTo(stored, s.creator_key),
      },
    ];
  }
}

function joinedTo(stored: StoredCreator[], key: string): CreatorRow['joined'] {
  return stored
    .filter((s) => s.joined_to === key)
    .map((s) => ({
      key: s.creator_key,
      label: s.label,
      channelName: creatorChannelName(s.channel),
      url: s.url,
    }));
}

export interface CreatorDetail {
  /** Their cited pieces, most cited first. */
  items: Array<CreatorItem & { channelName: string }>;
  itemCount: number;
  prompts: Array<{ id: string; text: string; answers: number; models: string[] }>;
}

const keyInput = z
  .string()
  .min(3)
  .max(300)
  .refine((key) => channelOfKey(key) !== null);

/** One person's cited pieces and the prompts whose answers cite them, over the same 30 days. */
export async function getCreatorDetail(brandId: string, key: string): Promise<CreatorDetail> {
  const id = brandInput.parse(brandId);
  const wanted = keyInput.parse(key);
  const { supabase } = await signedIn();
  const [day, stored] = await Promise.all([lastDay(supabase, id), storedCreators(supabase, id)]);
  const from = shiftDay(day, 1 - WINDOW_DAYS);
  const group = await oneCreator(supabase, id, wanted, stored, from, day);
  if (!group) return { items: [], itemCount: 0, prompts: [] };
  const stats = await statsOf(
    supabase,
    id,
    { [wanted]: group.urlIds },
    from,
    shiftDay(day, 1),
    true,
  );
  const items = group.items.filter((item) => item.answers > 0);
  return {
    items: items.slice(0, DETAIL_ITEMS),
    itemCount: items.length,
    prompts: (stats[wanted]?.prompt_list ?? [])
      .slice(0, DETAIL_PROMPTS)
      .map(({ id: promptId, text, answers, models }) => ({ id: promptId, text, answers, models })),
  };
}

/** One creator's cited addresses since a day, with those of the accounts joined to them. */
async function oneCreator(
  supabase: Client,
  brandId: string,
  key: string,
  stored: StoredCreator[],
  from: string,
  day: string,
) {
  const channels = new Set(
    [key, ...stored.filter((s) => s.joined_to === key).map((s) => s.creator_key)].flatMap(
      (k) => channelOfKey(k) ?? [],
    ),
  );
  const rows = await citedRows(
    supabase,
    brandId,
    [...channels].flatMap(creatorChannelDomains),
    from,
    from,
    day,
  );
  const { videos } = await videoChannels(
    rows.map((row) => row.url),
    { ask: false },
  );
  const group = groupCreators(rows, videos, joins(stored)).find((g) => g.key === key);
  if (!group) return null;
  return {
    ...group,
    items: group.items.map((item) => ({
      ...item,
      channelName: creatorChannelName(channelOfUrl(item.url) ?? group.channel),
    })),
  };
}

export interface CreatorResult {
  key: string;
  label: string;
  channelName: string;
  /** Null until the publish day is set. */
  liveOn: string | null;
  /** Days of answers after it so far, RESULT_DAYS at most. */
  days: number;
  prompts: number;
  before: { answers: number; named: number };
  after: { answers: number; named: number };
}

/**
 * For each followed creator whose piece is out: of the answers citing them,
 * how many name the brand, RESULT_DAYS before the publish day and after it,
 * over the prompts asked on both sides. What changed, not why.
 */
export async function getCreatorResults(brandId: string): Promise<CreatorResult[]> {
  const id = brandInput.parse(brandId);
  const { supabase } = await signedIn();
  const day = today();
  const stored = await storedCreators(supabase, id);
  const live = stored
    .filter((s) => s.followed && s.stage === 'live' && !s.joined_to)
    .slice(0, RESULTS_MAX);
  return Promise.all(
    live.map(async (s) => {
      const empty: CreatorResult = {
        key: s.creator_key,
        label: s.label,
        channelName: creatorChannelName(s.channel),
        liveOn: s.live_on,
        days: 0,
        prompts: 0,
        before: { answers: 0, named: 0 },
        after: { answers: 0, named: 0 },
      };
      if (!s.live_on || s.live_on > day) return empty;
      const start = shiftDay(s.live_on, -RESULT_DAYS);
      const end = [shiftDay(s.live_on, RESULT_DAYS), shiftDay(day, 1)].sort()[0];
      const days = Math.round((Date.parse(end) - Date.parse(s.live_on)) / 86_400_000);
      const group = await oneCreator(supabase, id, s.creator_key, stored, start, shiftDay(end, -1));
      if (!group) return { ...empty, days };
      const groups = { [s.creator_key]: group.urlIds };
      const [before, after] = await Promise.all([
        statsOf(supabase, id, groups, start, s.live_on, true),
        statsOf(supabase, id, groups, s.live_on, end, true),
      ]);
      return {
        ...empty,
        days,
        ...compareSamePrompts(
          before[s.creator_key]?.prompt_list ?? [],
          after[s.creator_key]?.prompt_list ?? [],
        ),
      };
    }),
  );
}

const accountInput = z
  .object({
    key: keyInput,
    label: z.string().trim().min(1).max(2000),
    url: z
      .string()
      .max(2048)
      .refine((url) => /^https?:\/\//.test(url)),
  })
  // The link the team opens goes to the account's own platform.
  .refine((account) => channelOfUrl(account.url) === channelOfKey(account.key));
export type CreatorAccount = z.infer<typeof accountInput>;

const rowFor = (brandId: string, userId: string, account: CreatorAccount) => ({
  brand_id: brandId,
  creator_key: account.key,
  channel: channelOfKey(account.key)!,
  label: account.label.slice(0, 300),
  url: account.url,
  created_by: userId,
  updated_at: new Date().toISOString(),
});

async function editor(brandId: string) {
  await assertWritable({ brandId });
  const id = brandInput.parse(brandId);
  const { supabase, user, role, organizationId } = await signedIn();
  if (!EDITORS.has(String(role))) throw new Error('Only Admins and Managers follow creators');
  return { supabase, user, brand: await editableBrand(supabase, id, organizationId) };
}

/** Follows a creator for the brand, or stops. Accounts joined to them stay joined. */
export async function setCreatorFollowed({
  brandId,
  account,
  followed,
}: {
  brandId: string;
  account: CreatorAccount;
  followed: boolean;
}): Promise<void> {
  await assertWritable({ brandId });
  const who = accountInput.parse(account);
  const { supabase, user, brand } = await editor(brandId);
  if (!followed) {
    // The stage and the note stay, for when they are followed again.
    const { error } = await supabase
      .from('brand_creators')
      .update({ followed: false, updated_at: new Date().toISOString() })
      .eq('brand_id', brand)
      .eq('creator_key', who.key);
    if (error) throw new Error(error.message);
    return;
  }
  const { count, error: countError } = await supabase
    .from('brand_creators')
    .select('creator_key', { count: 'exact', head: true })
    .eq('brand_id', brand)
    .eq('followed', true);
  if (countError) throw new Error(countError.message);
  if ((count ?? 0) >= FOLLOWED_MAX) throw new Error('Too many followed creators');
  const { error } = await supabase
    .from('brand_creators')
    .upsert(
      { ...rowFor(brand, user.id, who), followed: true },
      { onConflict: 'brand_id,creator_key' },
    );
  if (error) throw new Error(error.message);
}

const changeInput = z
  .object({
    stage: z.enum(CREATOR_STAGES),
    note: z.string().trim().max(500),
    liveOn: z.iso.date().nullable(),
  })
  .partial();

/** Changes a followed creator's stage, note or publish day. Going live sets today when no day is given. */
export async function updateCreator({
  brandId,
  key,
  change,
}: {
  brandId: string;
  key: string;
  change: z.infer<typeof changeInput>;
}): Promise<void> {
  await assertWritable({ brandId });
  const wanted = keyInput.parse(key);
  const { stage, note, liveOn } = changeInput.parse(change);
  if (stage && !stagesOf(kindOfKey(wanted)).includes(stage)) throw new Error('Invalid stage');
  const { supabase, brand } = await editor(brandId);
  const { data, error } = await supabase
    .from('brand_creators')
    .update({
      ...(stage && { stage }),
      ...(note !== undefined && { note }),
      ...(liveOn !== undefined ? { live_on: liveOn } : stage === 'live' && { live_on: today() }),
      updated_at: new Date().toISOString(),
    })
    .eq('brand_id', brand)
    .eq('creator_key', wanted)
    .eq('followed', true)
    .select('creator_key');
  if (error) throw new Error(error.message);
  if (!data?.length) throw new Error('Creator not followed');
}

/** Joins another account to a creator as the same person, or takes it apart again (`to` null). */
export async function joinCreator({
  brandId,
  account,
  to,
}: {
  brandId: string;
  account: CreatorAccount;
  to: string | null;
}): Promise<void> {
  await assertWritable({ brandId });
  const who = accountInput.parse(account);
  const main = to === null ? null : keyInput.parse(to);
  if (main === who.key) throw new Error('Same account');
  if ([who.key, ...(main ? [main] : [])].some((k) => kindOfKey(k) !== 'person')) {
    throw new Error('Only people are joined');
  }
  const { supabase, user, brand } = await editor(brandId);
  if (!main) {
    const { error } = await supabase
      .from('brand_creators')
      .update({ joined_to: null, updated_at: new Date().toISOString() })
      .eq('brand_id', brand)
      .eq('creator_key', who.key);
    if (error) throw new Error(error.message);
    return;
  }
  const stored = await storedCreators(supabase, brand);
  if (stored.some((s) => s.creator_key === main && s.joined_to)) {
    throw new Error('That account is joined to another');
  }
  // Accounts joined to this one follow it to the new main account.
  const { error: moveError } = await supabase
    .from('brand_creators')
    .update({ joined_to: main, updated_at: new Date().toISOString() })
    .eq('brand_id', brand)
    .eq('joined_to', who.key);
  if (moveError) throw new Error(moveError.message);
  const { error } = await supabase
    .from('brand_creators')
    .upsert(
      { ...rowFor(brand, user.id, who), followed: false, joined_to: main },
      { onConflict: 'brand_id,creator_key' },
    );
  if (error) throw new Error(error.message);
}
