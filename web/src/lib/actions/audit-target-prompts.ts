'use server';

import { revalidatePath } from 'next/cache';
import { API_BASE_URL } from '@/config/api';
import { createClient } from '@/lib/supabase/server';
import { assertWritable } from '@/lib/subscription-guard';
import { NO_ANSWER, responseFailure, type ReadFailure } from '@/lib/api-failure';
import type { PromptAddFailureCode } from '@/lib/actions/prompt';
import { acceptSuggestion } from '@/lib/actions/prompt-suggestions';
import { addPromptTargetUrl } from '@/lib/actions/prompt-workflow';
import type { DemandLevel } from '@/lib/prompt-demand';
import { cleanPickedEngines, type PickedPromptEngines } from '@/lib/prompt-engines';
import { demandThirds } from '@/lib/prompt-demand-level';

/**
 * A Site Audit page's Target prompts (Action Center plan, PR 6): which
 * tracked prompts are aimed at the page and whether it answers them, and
 * which suggested prompts fit it (the API's GET /api/audits/:id/target-prompts,
 * server lib/audit/target-prompts.js). Track adds a suggestion through the
 * Prompt Suggestions path, so the plan's limit applies as it does there, and
 * links it to the page; Aim at this page links a tracked prompt to it.
 * Both write with the person's own session (members read, admins and
 * managers write) and only on the audit's own brand.
 */

/** The brand's kind of site; null when none is set (neutral wording). */
export type TargetSiteType = 'ecommerce' | 'b2b' | 'b2c' | 'app' | null;

/** Where on the page a prompt is answered: under a heading, before the first one, or only in menus and footer. */
export type TargetAnswerSpot =
  | { kind: 'heading'; level: number; heading: string }
  | { kind: 'intro' }
  | { kind: 'rest' };

export interface AimedPrompt {
  promptId: string;
  text: string;
  /** Linked to the page by its target URL, or the page is the closest to its words. */
  source: 'linked' | 'matched';
  /** Null when the audit kept no outline of the page (one from before this). */
  answer: 'yes' | 'partly' | 'no' | null;
  spot: TargetAnswerSpot | null;
  /** Words of the prompt the page doesn't have, as written. */
  missing: string[];
  /** Answers over the window and those naming the brand. */
  visibility: { mentioned: number; answers: number };
}

export type SuggestionFitReason =
  | { kind: 'analytics' }
  | { kind: 'category' | 'product' | 'topic'; label: string }
  | { kind: 'heading'; level: number; heading: string }
  | { kind: 'title' }
  | { kind: 'text' };

export interface FittingSuggestion {
  suggestionId: string;
  text: string;
  reason: SuggestionFitReason;
  /**
   * How much its topic is searched, compared with the other suggestions here:
   * the top third High, the middle third Medium, the rest Low; null when
   * unknown. Read from the suggestion's guessed monthly searches, which never
   * reach the page (owner, 2026-12-14: no AI volume number to a user).
   */
  demand: DemandLevel | null;
}

/** A suggestion as the API sends it, with its guessed monthly searches. */
type FittingSuggestionRow = Omit<FittingSuggestion, 'demand'> & { estVolume: number | null };

export interface TargetPrompts {
  pageUrl: string;
  siteType: TargetSiteType;
  /** Whether "does the page answer it" could be read (the audit kept the page's outline). */
  answerRead: boolean;
  aimed: AimedPrompt[];
  aimedTotal: number;
  /** The days visibility is counted over. */
  visibilityDays: number;
  suggested: FittingSuggestion[];
  suggestedTotal: number;
  /** The brand's tracked prompts. */
  trackedTotal: number;
  /** The brand's other tracked prompts, to aim one at the page. */
  others: { id: string; text: string }[];
}

export type TargetPromptsRead = { ok: true; targetPrompts: TargetPrompts } | ReadFailure;

/** The audited page's target prompts. A failure comes back as a value, never thrown. */
export async function getAuditTargetPrompts(auditId: string): Promise<TargetPromptsRead> {
  const supabase = await createClient();
  const {
    data: { session },
  } = await supabase.auth.getSession();
  if (!session) return { ok: false, failure: 'session', retryable: false };
  try {
    const res = await fetch(
      `${API_BASE_URL}/api/audits/${encodeURIComponent(auditId)}/target-prompts`,
      {
        headers: { Authorization: `Bearer ${session.access_token}` },
        cache: 'no-store',
        signal: AbortSignal.timeout(20_000),
      },
    );
    if (!res.ok) return await responseFailure(res);
    const data = (await res.json()) as {
      targetPrompts: Omit<TargetPrompts, 'suggested'> & { suggested: FittingSuggestionRow[] };
    };
    const { suggested, ...rest } = data.targetPrompts;
    const levelOf = demandThirds(suggested.map((s) => s.estVolume ?? 0));
    return {
      ok: true,
      targetPrompts: {
        ...rest,
        suggested: suggested.map(({ estVolume, ...s }) => ({
          ...s,
          demand: levelOf(estVolume ?? 0),
        })),
      },
    };
  } catch {
    return NO_ANSWER;
  }
}

type ServerClient = Awaited<ReturnType<typeof createClient>>;

/** The audited page's address, when the audit is the brand's and the person can read it. */
async function auditPageUrl(
  supabase: ServerClient,
  brandId: string,
  auditId: string,
): Promise<string | null> {
  const { data } = await supabase
    .from('site_audits')
    .select('url, final_url')
    .eq('id', auditId)
    .eq('brand_id', brandId)
    .maybeSingle();
  return (data?.final_url as string | null) ?? (data?.url as string | null) ?? null;
}

const PAGE_NOT_FOUND = 'This audit was not found.';
const PROMPT_NOT_FOUND = 'This prompt was not found.';

export type TrackForPageResult =
  | {
      promptId: string;
      /** Saved waiting for a spot, not tracked (the plan's prompt locations were full). */
      waiting?: true;
      /** Tracked, but the link to the page couldn't be saved. */
      notLinked?: true;
    }
  | { error: string; code?: PromptAddFailureCode };

/**
 * Track a suggestion from a page's Target prompts and link it to the page.
 * The suggestion is added as Prompt Suggestions adds it (acceptSuggestion:
 * the plan's limit, a full plan's waiting list, its topic), then the page
 * becomes its target URL. The audit and the suggestion must both be the
 * brand's.
 */
export async function trackSuggestionForPage(
  brandId: string,
  auditId: string,
  suggestionId: string,
  engines?: PickedPromptEngines,
): Promise<TrackForPageResult> {
  await assertWritable({ brandId });
  const supabase = await createClient();
  const [pageUrl, suggestion] = await Promise.all([
    auditPageUrl(supabase, brandId, auditId),
    supabase
      .from('prompt_suggestions')
      .select('id')
      .eq('id', suggestionId)
      .eq('brand_id', brandId)
      .maybeSingle(),
  ]);
  if (!pageUrl) return { error: PAGE_NOT_FOUND };
  if (!suggestion.data) return { error: 'Suggestion not found or already processed' };

  const added = await acceptSuggestion(suggestionId, cleanPickedEngines(engines));
  if ('error' in added) return added;
  const linked = await addPromptTargetUrl(added.promptId, pageUrl);
  revalidatePath('/dashboard/audit');
  return {
    promptId: added.promptId,
    ...(added.waiting && { waiting: true as const }),
    ...('error' in linked && { notLinked: true as const }),
  };
}

export type AimAtPageResult = { ok: true; alreadyAimed?: true } | { error: string };

/**
 * Aim one of the brand's tracked prompts at the audited page: the page
 * becomes one of its target URLs. The audit and the prompt must both be the
 * brand's; a prompt already aimed at the page is left as it is.
 */
export async function aimPromptAtPage(
  brandId: string,
  auditId: string,
  promptId: string,
): Promise<AimAtPageResult> {
  await assertWritable({ brandId });
  const supabase = await createClient();
  const [pageUrl, prompt] = await Promise.all([
    auditPageUrl(supabase, brandId, auditId),
    supabase
      .from('prompts')
      .select('id, prompt_sets!inner(brand_id)')
      .eq('id', promptId)
      .eq('prompt_sets.brand_id', brandId)
      .maybeSingle(),
  ]);
  if (!pageUrl) return { error: PAGE_NOT_FOUND };
  if (!prompt.data) return { error: PROMPT_NOT_FOUND };

  const linked = await addPromptTargetUrl(promptId, pageUrl);
  if ('error' in linked) {
    // The prompt_target_urls unique key: the page is one of its targets already.
    if (linked.error === 'This URL is already targeted for this prompt') {
      return { ok: true, alreadyAimed: true };
    }
    return { error: linked.error };
  }
  revalidatePath('/dashboard/audit');
  return { ok: true };
}
