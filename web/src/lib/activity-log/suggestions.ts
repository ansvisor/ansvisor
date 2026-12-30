import type { SupabaseClient } from '@supabase/supabase-js';
import type { ContentWrittenKind, SuggestionKind } from './actions';
import { admin, sessionActorId } from './record';
import {
  logAfterAnswer,
  logContentWritten,
  logSuggestions,
  type SuggestionDecision,
} from './usage';
import { currentVia } from './via';

/**
 * Suggestions decided and content written in the web app, noted for the
 * activity log (#3891) once the answer is on its way: never waited for,
 * never thrown. The workspace and brand come from the database, not from
 * the caller. Server only, and never a server action.
 */

/** A server client reading as the signed-in person. */
type SessionClient = Pick<SupabaseClient, 'from' | 'auth'>;

interface Decided {
  kind: SuggestionKind;
  decision: SuggestionDecision;
}

/** Suggestions read per request, so the ids fit in one URL. */
const READ_AT_ONCE = 100;

const TABLES = { prompt: 'prompt_suggestions', topic: 'topic_suggestions' } as const;

/** Nothing the log needs may fail what it is about. */
function note(log: () => Promise<void>): void {
  logAfterAnswer(async () => {
    try {
      await log();
    } catch (err) {
      console.error('Activity log: could not note what was done:', err);
    }
  });
}

async function organizationOf(brandId: string): Promise<string | null> {
  const { data, error } = await (await admin())
    .from('brands')
    .select('organization_id')
    .eq('id', brandId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return (data?.organization_id as string | null | undefined) ?? null;
}

/**
 * `count` suggestions of a brand decided at once by the signed-in person, or
 * by `userId`. For a brand the caller has read or written as that person.
 */
export function noteSuggestions(
  who: SessionClient | { userId: string },
  decided: Decided & { brandId: string; count: number },
): void {
  if (decided.count <= 0) return;
  const via = currentVia();
  note(async () => {
    const organizationId = await organizationOf(decided.brandId);
    if (!organizationId) return;
    const userId = 'userId' in who ? who.userId : await sessionActorId(who);
    await logSuggestions({ ...decided, organizationId, userId, via });
  });
}

/**
 * Suggestions decided at once, by id: one row a brand. Only the ones the
 * signed-in person can read count.
 */
export function noteSuggestionsById(
  supabase: SessionClient,
  decided: Decided & { kind: keyof typeof TABLES; ids: readonly string[] },
): void {
  const { ids, ...what } = decided;
  if (ids.length === 0) return;
  const via = currentVia();
  note(async () => {
    const counts = new Map<string, number>();
    for (let i = 0; i < ids.length; i += READ_AT_ONCE) {
      const { data, error } = await supabase
        .from(TABLES[what.kind])
        .select('brand_id')
        .in('id', ids.slice(i, i + READ_AT_ONCE));
      if (error) throw new Error(error.message);
      for (const { brand_id: brandId } of (data ?? []) as { brand_id: string }[]) {
        counts.set(brandId, (counts.get(brandId) ?? 0) + 1);
      }
    }
    if (counts.size === 0) return;
    const userId = await sessionActorId(supabase);
    for (const [brandId, count] of counts) {
      const organizationId = await organizationOf(brandId);
      if (organizationId) {
        await logSuggestions({ ...what, brandId, count, organizationId, userId, via });
      }
    }
  });
}

/** A prompt suggestion dismissed by a run with no session, as its person, in their workspace. */
export function noteRunDismissed(
  actor: { userId: string; organizationId: string },
  suggestionId: string,
): void {
  const via = currentVia();
  note(async () => {
    const { data, error } = await (await admin())
      .from('prompt_suggestions')
      .select('brand_id, brands!inner(organization_id)')
      .eq('id', suggestionId)
      .eq('brands.organization_id', actor.organizationId)
      .maybeSingle();
    if (error) throw new Error(error.message);
    if (!data) return;
    await logSuggestions({
      ...actor,
      kind: 'prompt',
      decision: 'dismissed',
      brandId: data.brand_id as string,
      count: 1,
      via,
    });
  });
}

/** A page Chat, or an agent in it, wrote into a draft of the person's workspace. */
export function noteDraftWritten(
  ctx: { userId: string; organizationId: string | null },
  draftId: string,
  kind: ContentWrittenKind,
): void {
  const { userId, organizationId } = ctx;
  if (!organizationId) return;
  const via = currentVia();
  note(async () => {
    const { data, error } = await (await admin())
      .from('content_drafts')
      .select('brand_id, brands!inner(organization_id)')
      .eq('id', draftId)
      .eq('brands.organization_id', organizationId)
      .maybeSingle();
    if (error) throw new Error(error.message);
    if (!data) return;
    await logContentWritten({
      organizationId,
      brandId: data.brand_id as string,
      userId,
      kind,
      draftId,
      via,
    });
  });
}
