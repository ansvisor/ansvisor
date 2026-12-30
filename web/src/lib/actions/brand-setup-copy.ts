'use server';

import { z } from 'zod';
import type { Json, TablesUpdate } from '@/types/supabase';
import { brandRulesValid } from '@/lib/content/brand-rules';
import { cleanContentRules, contentRulesOf } from '@/lib/content/content-rules';
import { parseFunnelStage } from '@/lib/funnel-stages';
import { brandRenamer, SETUP_COPY_PROMPTS_MAX, type BrandSetup } from '@/lib/setup-copy';
import { assertWritable } from '@/lib/subscription-guard';
import { createClient } from '@/lib/supabase/server';

/**
 * Add Brand from another brand's setup (#4239). Both brands are read as the
 * signed-in person, in their own workspace, so the row policies decide which
 * they can see and change: never the admin client. The old brand is only
 * read. Connections, keys, brand facts, results, content and people are
 * neither read nor copied.
 */

type Client = Awaited<ReturnType<typeof createClient>>;

const id = z.guid();
const BRAND_COLUMNS =
  'id, organization_id, name, aliases, region, language, brand_rules, prompt_rules, content_rules, trusted_sources, brand_domains(domain, is_primary)';

async function signedIn() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return null;
  const { data: profile } = await supabase
    .from('profiles')
    .select('role, organization_id')
    .eq('id', user.id)
    .maybeSingle();
  if (!profile?.organization_id) return null;
  return { supabase, user, role: String(profile.role), organizationId: profile.organization_id };
}

/** One of the workspace's brands the person can see; the demo brand is none. */
async function readBrand(supabase: Client, organizationId: string, brandId: string) {
  const { data, error } = await supabase
    .from('brands')
    .select(BRAND_COLUMNS)
    .eq('id', brandId)
    .eq('organization_id', organizationId)
    .eq('is_demo', false)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return data;
}
type BrandRow = NonNullable<Awaited<ReturnType<typeof readBrand>>>;

const domainOf = (brand: BrandRow) =>
  (brand.brand_domains.find((d) => d.is_primary) ?? brand.brand_domains[0])?.domain ?? '';

/** The standards that carry over: the brand's own product names are its facts, so they stay behind. */
const rulesOf = (brand: BrandRow) => ({
  ...contentRulesOf(brand.content_rules),
  signatureTerms: [],
});

function countRules(brand: BrandRow): number {
  const rules = rulesOf(brand);
  return (
    brand.brand_rules.length +
    brand.prompt_rules.length +
    brand.trusted_sources.length +
    rules.bannedPhrases.length +
    rules.blockedDomains.length +
    rules.allowedDomains.length +
    rules.always.length +
    rules.never.length +
    (rules.voice ? 1 : 0)
  );
}

/** What Add Brand can copy from one of the person's brands; null when it can't be read. */
export async function getBrandSetup(brandId: string): Promise<BrandSetup | null> {
  if (!id.safeParse(brandId).success) return null;
  try {
    const session = await signedIn();
    if (!session) return null;
    const { supabase, organizationId } = session;
    const brand = await readBrand(supabase, organizationId, brandId);
    if (!brand) return null;

    const [topics, competitors, prompts, change, visibility, columns] = await Promise.all([
      supabase
        .from('topics')
        .select('id, name')
        .eq('brand_id', brandId)
        .eq('is_active', true)
        .order('created_at'),
      supabase
        .from('competitors')
        .select('name, domain')
        .eq('brand_id', brandId)
        .order('created_at'),
      supabase
        .from('prompts')
        .select(
          'text, topic_id, funnel_stage, tags, platforms, models, regions, prompt_sets!inner(brand_id)',
          { count: 'exact' },
        )
        .eq('prompt_sets.brand_id', brandId)
        .eq('is_active', true)
        .order('created_at')
        .order('id')
        .range(0, SETUP_COPY_PROMPTS_MAX - 1),
      supabase.from('brand_change_alert_settings').select('brand_id').eq('brand_id', brandId),
      supabase.from('brand_visibility_alerts').select('brand_id').eq('brand_id', brandId),
      supabase.from('prompt_table_views').select('id').eq('brand_id', brandId),
    ]);
    const failed = topics.error ?? competitors.error ?? prompts.error;
    if (failed) throw new Error(failed.message);

    const topicNames = new Map((topics.data ?? []).map((t) => [t.id, t.name]));
    const rows = prompts.data ?? [];
    const each = (pick: (row: (typeof rows)[number]) => string[]) => [
      ...new Set(rows.flatMap(pick)),
    ];
    return {
      brandId,
      name: brand.name,
      aliases: brand.aliases ?? [],
      domain: domainOf(brand),
      region: brand.region ?? 'US',
      language: brand.language ?? 'en',
      topics: [...topicNames.values()],
      competitors: (competitors.data ?? []).map((c) => ({ name: c.name, domain: c.domain })),
      prompts: rows.map((p) => ({
        text: p.text,
        topic: (p.topic_id && topicNames.get(p.topic_id)) || null,
        stage: parseFunnelStage(p.funnel_stage ?? '') ?? null,
        tags: p.tags ?? [],
        platforms: p.platforms ?? [],
        models: p.models ?? [],
        regions: p.regions ?? [],
      })),
      promptTotal: prompts.count ?? rows.length,
      platforms: each((p) => p.platforms ?? []),
      models: each((p) => p.models ?? []),
      regions: each((p) => p.regions ?? []),
      rules: countRules(brand),
      alerts: Boolean(change.data?.length || visibility.data?.length),
      columns: Boolean(columns.data?.length),
    };
  } catch (error) {
    console.error('[brand-setup-copy] could not read the setup:', error);
    return null;
  }
}

/** Every text in a stored value, renamed. */
function renameIn(value: Json, rename: (text: string) => string): Json {
  if (typeof value === 'string') return rename(value);
  if (Array.isArray(value)) return value.map((item) => renameIn(item, rename));
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value).map(([key, item]) => [key, renameIn(item ?? null, rename)]),
    );
  }
  return value;
}

export type AppliedPart = 'rules' | 'alerts' | 'columns';

const applyInput = z.object({
  sourceId: id,
  brandId: id,
  rules: z.boolean(),
  alerts: z.boolean(),
  columns: z.boolean(),
});

/**
 * The parts Add Brand has no step of its own for, written to the new brand at
 * the end: content rules (with the new brand's name), alerts, and the
 * person's columns with the ones shared on the brand. Answers with the parts
 * that couldn't be copied, for the page to name; the setup goes on.
 */
export async function applyBrandSetup(input: {
  sourceId: string;
  brandId: string;
  rules: boolean;
  alerts: boolean;
  columns: boolean;
}): Promise<{ failed: AppliedPart[] }> {
  const parsed = applyInput.safeParse(input);
  const asked = (['rules', 'alerts', 'columns'] as const).filter((part) => input?.[part] === true);
  if (!parsed.success || input.sourceId === input.brandId) return { failed: asked };
  const { sourceId, brandId } = parsed.data;
  await assertWritable({ onboarding: true, brandId: input.brandId });

  const session = await signedIn();
  if (!session || !['admin', 'manager'].includes(session.role)) return { failed: asked };
  const { supabase, user, organizationId } = session;
  const [source, target] = await Promise.all([
    readBrand(supabase, organizationId, sourceId),
    readBrand(supabase, organizationId, brandId),
  ]);
  if (!source || !target) return { failed: asked };

  const copy: Record<AppliedPart, () => Promise<void>> = {
    rules: () => copyRules(supabase, source, target),
    alerts: () => copyAlerts(supabase, organizationId, user.id, sourceId, brandId),
    columns: () => copyColumns(supabase, user.id, source, target),
  };
  const failed: AppliedPart[] = [];
  for (const part of asked) {
    try {
      await copy[part]();
    } catch (error) {
      console.error(`[brand-setup-copy] could not copy the ${part}:`, error);
      failed.push(part);
    }
  }
  return { failed };
}

async function copyRules(supabase: Client, source: BrandRow, target: BrandRow) {
  const rename = brandRenamer(
    { name: source.name, aliases: source.aliases ?? [], domain: domainOf(source) },
    { name: target.name, domain: domainOf(target) },
  );
  const list = (rules: string[]) => [...new Set(rules.map(rename))];
  const update: TablesUpdate<'brands'> = { trusted_sources: list(source.trusted_sources) };
  for (const key of ['brand_rules', 'prompt_rules'] as const) {
    // A longer name can take a rule past its limit: that one stays behind.
    update[key] = list(source[key]).filter((rule) => brandRulesValid([rule]));
  }
  const cleaned = cleanContentRules(
    contentRulesOf(renameIn(rulesOf(source) as unknown as Json, rename)),
  );
  if ('rules' in cleaned) update.content_rules = cleaned.rules;
  const { data, error } = await supabase
    .from('brands')
    .update(update)
    .eq('id', target.id)
    .select('id');
  if (error) throw new Error(error.message);
  if (!data?.length) throw new Error('not allowed');
}

async function copyAlerts(
  supabase: Client,
  organizationId: string,
  userId: string,
  sourceId: string,
  brandId: string,
) {
  const [change, visibility] = await Promise.all([
    supabase
      .from('brand_change_alert_settings')
      .select(
        'enabled, visibility_points, share_of_voice_points, negative_sentiment_points, position_places, citation_share_points, competitors, min_answers',
      )
      .eq('brand_id', sourceId)
      .maybeSingle(),
    supabase
      .from('brand_visibility_alerts')
      .select('threshold')
      .eq('brand_id', sourceId)
      .maybeSingle(),
  ]);
  if (change.error ?? visibility.error) throw new Error('could not read the alerts');
  const own = { brand_id: brandId, organization_id: organizationId, updated_by: userId };
  if (change.data) {
    const { error } = await supabase
      .from('brand_change_alert_settings')
      .upsert({ ...change.data, ...own }, { onConflict: 'brand_id' });
    if (error) throw new Error(error.message);
  }
  if (visibility.data) {
    const { error } = await supabase
      .from('brand_visibility_alerts')
      .upsert({ ...visibility.data, ...own }, { onConflict: 'brand_id' });
    if (error) throw new Error(error.message);
  }
}

async function copyColumns(supabase: Client, userId: string, source: BrandRow, target: BrandRow) {
  // The policies show the person's own row and the shared one, no one else's.
  const { data, error } = await supabase
    .from('prompt_table_views')
    .select('user_id, columns')
    .eq('brand_id', source.id);
  if (error) throw new Error(error.message);
  if (!data?.length) return;
  // A column of the old brand's main country follows the new brand's.
  const ending = `:${source.region ?? 'US'}`;
  const region = (text: string) =>
    text.startsWith('loc:') && text.endsWith(ending)
      ? `${text.slice(0, -ending.length)}:${target.region ?? 'US'}`
      : text;
  const { error: saveError } = await supabase.from('prompt_table_views').upsert(
    data.map((row) => ({
      brand_id: target.id,
      user_id: row.user_id === null ? null : userId,
      columns: renameIn(row.columns, region),
      updated_by: userId,
    })),
    { onConflict: 'brand_id,user_id' },
  );
  if (saveError) throw new Error(saveError.message);
}
