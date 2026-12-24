'use server';

/**
 * Getting started: the 7 set-up steps (8 for an online store), as Today's
 * "Finish setting up" and Chat's onboarding read list them. Reads the
 * brand's facts in one call (getting_started_facts, 00196), with whether it
 * sells online and its catalog synced beside it, and its conversion setup
 * (conversion_setup_facts, 00617) for Turn on conversions, and turns them
 * into steps in lib/getting-started/steps.ts; stores only what the data
 * can't show — a page opened, an optional step skipped.
 */

import { createClient } from '@/lib/supabase/server';
import { dbClient } from '@/lib/supabase/scoped';
import { conversionStepFor, readConversionSetup } from '@/lib/conversion-setup';
import { isManager } from '@/lib/session-role';
import {
  GETTING_STARTED_STEPS,
  buildGettingStarted,
  isPageOpenedStep,
  parseGettingStartedFacts,
  type GettingStartedFacts,
  type GettingStartedStatus,
} from '@/lib/getting-started/steps';
import { assertWritable } from '@/lib/subscription-guard';
import {
  PROMPTS_GUIDE_MARKED,
  isPromptsGuideStep,
  promptsGuideRecordKey,
} from '@/lib/prompts-guide';

/** What the database says when a write would change the demo brand (00381). */
const DEMO_BRAND = 'demo_brand';

type Client = Awaited<ReturnType<typeof dbClient>>;

/**
 * Whether the brand sells online (isEcommerceBrand: Shopping mode on or
 * site type e-commerce) and has a catalog source (feed URL, upload or
 * connected store) synced without error, as Settings › Integrations' product
 * catalog says (getSuggestionSourceStates). Keyed by the brand the facts'
 * call reads, through the same client. A failed read leaves the store's
 * step out rather than failing the steps.
 */
async function storeFacts(
  supabase: Client,
  brandId: string,
): Promise<{ sells_online: boolean; catalog_synced: boolean }> {
  const [brand, sources] = await Promise.all([
    supabase
      .from('brands')
      .select('site_type, shopping_mode_enabled')
      .eq('id', brandId)
      .maybeSingle(),
    supabase.from('catalog_sources').select('last_status, last_synced_at').eq('brand_id', brandId),
  ]);
  if (brand.error)
    console.error('[getting-started] could not read the brand:', brand.error.message);
  if (sources.error) {
    console.error('[getting-started] could not read the catalog:', sources.error.message);
  }
  return {
    sells_online:
      brand.data?.shopping_mode_enabled === true || brand.data?.site_type === 'ecommerce',
    catalog_synced: (sources.data ?? []).some(
      (row) => row.last_status === 'ok' && Boolean(row.last_synced_at),
    ),
  };
}

/**
 * The snippet's first AI visit, and Turn on conversions as the person asking
 * gets it (conversionStepFor): listed for an admin or manager once AI visits
 * come in. Who is asking is read only then; a read with no person (the
 * service role's, for MCP) lists no step. A failed read leaves the step out
 * rather than failing the steps.
 */
async function conversionFacts(
  supabase: Client,
  brandId: string,
): Promise<Pick<GettingStartedFacts, 'firstVisitAt' | 'conversionStep'>> {
  const setup = await readConversionSetup(supabase, brandId);
  if (!setup?.firstVisitAt) return { firstVisitAt: null, conversionStep: null };
  const manager = await isManager(supabase).catch((err) => {
    console.error('[getting-started] could not read the role:', err);
    return false;
  });
  return { firstVisitAt: setup.firstVisitAt, conversionStep: conversionStepFor(setup, manager) };
}

/** getting_started_facts with the store's facts, or null for a brand the caller can't see. */
async function readFacts(brandId: string): Promise<GettingStartedFacts | null> {
  const supabase = await dbClient();
  const [{ data, error }, store, conversions] = await Promise.all([
    supabase.rpc('getting_started_facts', { p_brand_id: brandId }),
    storeFacts(supabase, brandId),
    conversionFacts(supabase, brandId),
  ]);
  if (error) throw new Error(error.message);
  if (!data || typeof data !== 'object' || Array.isArray(data)) return null;
  const facts = parseGettingStartedFacts({ ...data, ...store });
  return facts && { ...facts, ...conversions };
}

/** The brand's steps, or null for a brand the caller can't see. */
export async function getGettingStarted(brandId: string): Promise<GettingStartedStatus | null> {
  const facts = await readFacts(brandId);
  return facts ? buildGettingStarted(facts) : null;
}

/**
 * The brand's facts as read, for a list that ticks its own steps from them
 * (the Prompts page's guide, lib/prompts-guide.ts); null for a brand the
 * caller can't see. A read: RLS decides the brand (security invoker).
 */
export async function getGettingStartedFacts(brandId: string): Promise<GettingStartedFacts | null> {
  return readFacts(brandId);
}

/** A page opened, as recorded: whether it counts now (or did before), or why it couldn't be. */
export type PageOpenedResult =
  | { ok: true; recorded: boolean }
  | { ok: false; failure: 'step' | 'failed' };

/**
 * One of the explore pages was opened. Recorded once the brand's first
 * answers are in, so a page opened while it had nothing to show doesn't
 * count: `recorded` says whether the step counts, now or before. Open while
 * the workspace is read-only: a trace of reading, which changes nothing.
 * The demo brand's sample data keeps no steps (00381 refuses the write):
 * nothing is recorded and nothing is said. Answers as a value and never
 * throws (#1777), so a page's open never ends in an error.
 */
export async function markGettingStartedPageOpened(
  brandId: string,
  step: string,
): Promise<PageOpenedResult> {
  try {
    if (!isPageOpenedStep(step)) return { ok: false, failure: 'step' };
    const supabase = await createClient();
    const { data, error } = await supabase.rpc('getting_started_page_opened', {
      p_brand_id: brandId,
      p_step: step,
    });
    if (error?.message === DEMO_BRAND) return { ok: true, recorded: false };
    if (error) {
      console.error('[getting-started] could not record a page opened:', error.message);
      return { ok: false, failure: 'failed' };
    }
    return { ok: true, recorded: data === true };
  } catch (error) {
    console.error('[getting-started] could not record a page opened:', error);
    return { ok: false, failure: 'failed' };
  }
}

/** Skip an optional step (Search Console, Analytics). It counts as complete. */
export async function skipGettingStartedStep(brandId: string, step: string): Promise<void> {
  await assertWritable({ brandId });
  if (!GETTING_STARTED_STEPS.some((s) => s.key === step && s.optional)) {
    throw new Error('not an optional step');
  }
  const supabase = await createClient();
  const { error } = await supabase
    .from('getting_started_steps')
    .upsert(
      { brand_id: brandId, step, state: 'skipped', updated_at: new Date().toISOString() },
      { onConflict: 'brand_id,step' },
    );
  if (error) throw new Error(error.message);
}

/**
 * Run Getting started for the brand: an existing brand's "Start getting
 * started", or "Run" on a new brand's question. Starting again after a skip
 * clears it. Admins and managers only (00197); the started time is kept, so
 * steps finished meanwhile still count.
 */
export async function startGettingStarted(brandId: string): Promise<void> {
  await assertWritable({ brandId });
  const supabase = await createClient();
  const { error } = await supabase
    .from('getting_started')
    .upsert(
      { brand_id: brandId, confirmed_at: new Date().toISOString(), dismissed_at: null },
      { onConflict: 'brand_id' },
    );
  if (error) throw new Error(error.message);
}

/**
 * The Prompts page's guide (UX-11): skip one of its steps, or mark done the
 * one the brand's data can't show (More tracking). Kept with the brand's
 * other Getting started records, under the step's `prompts_guide_` key, so
 * every person of the brand sees it. Errors come back as a value.
 */
export async function setPromptsGuideStep(
  brandId: string,
  step: string,
  state: 'skipped' | 'done',
): Promise<{ ok: true } | { ok: false }> {
  await assertWritable({ brandId });
  if (!isPromptsGuideStep(step)) return { ok: false };
  if (state === 'done' && !PROMPTS_GUIDE_MARKED.has(step)) return { ok: false };
  const supabase = await createClient();
  const { error } = await supabase.from('getting_started_steps').upsert(
    {
      brand_id: brandId,
      step: promptsGuideRecordKey(step),
      state,
      updated_at: new Date().toISOString(),
    },
    { onConflict: 'brand_id,step' },
  );
  if (error) {
    console.error('[getting-started] could not keep a guide step:', error.message);
    return { ok: false };
  }
  return { ok: true };
}

/**
 * Skip Getting started: the actions list goes back to normal, the steps
 * already done stay done, and Start brings it back. An upsert, as Start is:
 * a brand from before 00196 has no row until now, and Today's Hide skips it
 * for the brand all the same. Admins and managers only (00197's insert and
 * update policies); anyone else's write is refused.
 */
export async function skipGettingStarted(brandId: string): Promise<void> {
  await assertWritable({ brandId });
  const supabase = await createClient();
  const { data, error } = await supabase
    .from('getting_started')
    .upsert(
      { brand_id: brandId, dismissed_at: new Date().toISOString() },
      { onConflict: 'brand_id' },
    )
    .select('brand_id');
  if (error) throw new Error(error.message);
  // RLS lets only admins and managers write: nothing changed otherwise.
  if (!data?.length) throw new Error('not skipped');
}
