'use server';

import { z } from 'zod';
import {
  CLIENT_COMMENT_MAX,
  CLIENT_DECISIONS,
  CLIENT_NAME_MAX,
  type ClientAnswer,
  type ClientDecision,
} from '@/lib/content/client-approval';
import { answersFull, hitShareLink, readSharedDraft } from '@/lib/content/share-link';
import { subscriptionActiveFor } from '@/lib/mcp/subscription-gate';

/**
 * A client's answer on a shared Content draft (00606): approve it, or ask
 * for changes with a comment. No one is signed in: the token is the only
 * key, and every read and the write are held to the draft, brand and
 * organization its link was made for (readSharedDraft). The client gives no
 * e-mail or contact details, only an optional free-text name.
 *
 * Refused, with nothing written: words too long or a change asked without a
 * comment (invalid); a link that doesn't work (unavailable); a link over its
 * request limit or its answers for the hour (rateLimited); and a workspace
 * whose plan isn't active (readOnly), checked here as there is no session
 * for assertWritable to read.
 */

export interface AnswerSharedDraftInput {
  decision: ClientDecision;
  comment: string;
  name: string;
}

export type AnswerSharedDraftResult =
  | { ok: true; answer: ClientAnswer }
  | { ok: false; failure: 'invalid' | 'unavailable' | 'rateLimited' | 'readOnly' };

const answerInput = z
  .object({
    decision: z.enum(CLIENT_DECISIONS),
    comment: z.string().trim().max(CLIENT_COMMENT_MAX),
    name: z.string().trim().max(CLIENT_NAME_MAX),
  })
  .refine((input) => input.decision === 'approved' || input.comment.length > 0);

export async function answerSharedDraft(
  token: string,
  input: AnswerSharedDraftInput,
): Promise<AnswerSharedDraftResult> {
  const parsed = answerInput.safeParse(input);
  if (typeof token !== 'string' || !parsed.success) return { ok: false, failure: 'invalid' };
  const { decision, comment, name } = parsed.data;

  const { supabaseAdmin } = await import('@/lib/supabase/admin');
  const now = new Date();
  const shared = await readSharedDraft(token, { db: supabaseAdmin, now });
  if (!shared) return { ok: false, failure: 'unavailable' };
  if (!(await hitShareLink(supabaseAdmin, shared.linkId)).ok) {
    return { ok: false, failure: 'rateLimited' };
  }
  if (await answersFull(supabaseAdmin, shared.linkId, now)) {
    return { ok: false, failure: 'rateLimited' };
  }
  if (!(await subscriptionActiveFor(shared.organizationId))) {
    return { ok: false, failure: 'readOnly' };
  }

  const { data, error } = await supabaseAdmin
    .from('content_client_reviews')
    .insert({
      draft_id: shared.draftId,
      link_id: shared.linkId,
      decision,
      comment,
      reviewer_name: name || null,
    })
    .select('decision, created_at')
    .single();
  if (error) throw new Error(`Could not save the answer: ${error.message}`);
  return { ok: true, answer: { decision, createdAt: data.created_at as string } };
}
