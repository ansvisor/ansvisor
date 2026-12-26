'use server';

import { z } from 'zod';
import { createClient } from '@/lib/supabase/server';
import { isManager } from '@/lib/session-role';
import { assertWritable } from '@/lib/subscription-guard';
import { hashShareToken, newShareToken } from '@/lib/reports/share-link';
import { isShareLinkDays, shareLinkExpiry } from '@/lib/reports/share-link-days';
import {
  SHARE_CONTENT_PATH,
  isClientDecision,
  type ClientReview,
} from '@/lib/content/client-approval';
import { pitchShareLinkExpiry } from '@/lib/pitch-usage';
import { logShareLink } from '@/lib/activity-log/connections';
import { sessionActorId } from '@/lib/activity-log/record';

/**
 * Client approval links (00606), made and turned off from a draft in the
 * Content Editor by an Admin or a Manager, as report share links (00599).
 * The links table has no policies: every read and write of it here goes
 * through the service role, after the person's own read of the draft (RLS:
 * another workspace's draft isn't found) and their brand access, so a link
 * is only ever made or turned off for a draft they can reach. The link
 * keeps the draft's brand and organization, which the public page holds
 * the draft to.
 *
 * The client's answers are read through the member's own session: any
 * member who can read the draft reads them (00606's policy).
 */

export interface DraftShareLink {
  id: string;
  createdAt: string;
  expiresAt: string;
  revokedAt: string | null;
}

type Server = Awaited<ReturnType<typeof createClient>>;

const draftId = z.guid();

/** How many answers and links the editor lists, newest first. */
const LIST_LIMIT = 50;

/**
 * The draft, when the signed-in person is a manager who can reach its
 * brand, with its brand's organization; null otherwise.
 */
async function managedDraft(
  supabase: Server,
  id: string,
): Promise<{
  id: string;
  brandId: string;
  organizationId: string;
  archived: boolean;
  title: string | null;
} | null> {
  if (!draftId.safeParse(id).success || !(await isManager(supabase))) return null;
  const { data: draft, error } = await supabase
    .from('content_drafts')
    .select('id, brand_id, title, archived_at, brands(organization_id)')
    .eq('id', id)
    .maybeSingle();
  if (error) throw new Error(error.message);
  const organizationId = draft?.brands?.organization_id;
  if (!draft || !organizationId) return null;
  const { data: allowed, error: accessError } = await supabase.rpc('can_access_brand', {
    p_brand_id: draft.brand_id,
  });
  if (accessError) throw new Error(accessError.message);
  if (allowed !== true) return null;
  return {
    id: draft.id,
    brandId: draft.brand_id,
    organizationId,
    archived: draft.archived_at !== null,
    title: draft.title,
  };
}

const admin = async () => (await import('@/lib/supabase/admin')).supabaseAdmin;

const linkOf = (row: {
  id: string;
  created_at: string;
  expires_at: string;
  revoked_at: string | null;
}): DraftShareLink => ({
  id: row.id,
  createdAt: row.created_at,
  expiresAt: row.expires_at,
  revokedAt: row.revoked_at ?? null,
});

/** A draft's links, newest first, without their tokens; empty for one the person can't manage. */
export async function getDraftShareLinks(id: string): Promise<DraftShareLink[]> {
  const supabase = await createClient();
  const draft = await managedDraft(supabase, id);
  if (!draft) return [];
  const { data, error } = await (await admin())
    .from('content_share_links')
    .select('id, created_at, expires_at, revoked_at')
    .eq('draft_id', draft.id)
    .eq('brand_id', draft.brandId)
    .eq('organization_id', draft.organizationId)
    .order('created_at', { ascending: false })
    .limit(LIST_LIMIT);
  if (error) throw new Error(error.message);
  return (data ?? []).map(linkOf);
}

export type CreateDraftShareLinkResult =
  | { ok: true; path: string; link: DraftShareLink }
  | { ok: false; failure: 'notAllowed' | 'invalid' | 'archived' };

/**
 * A new link to the draft for `days` days. Its address (`path`, under the
 * app's origin) is returned this once: only the token's hash is kept. An
 * archived draft gets none: its links don't open.
 */
export async function createDraftShareLink(
  id: string,
  days: number,
): Promise<CreateDraftShareLinkResult> {
  await assertWritable();
  if (!isShareLinkDays(days)) return { ok: false, failure: 'invalid' };
  const supabase = await createClient();
  const draft = await managedDraft(supabase, id);
  if (!draft) return { ok: false, failure: 'notAllowed' };
  if (draft.archived) return { ok: false, failure: 'archived' };
  await assertWritable({ brandId: draft.brandId });
  const {
    data: { user },
  } = await supabase.auth.getUser();
  const token = newShareToken();
  const now = new Date();
  // A pitch project's link ends no later than the pitch is deleted (00677).
  const expiresAt = await pitchShareLinkExpiry(supabase, draft.brandId, shareLinkExpiry(days, now));
  const { data, error } = await (
    await admin()
  )
    .from('content_share_links')
    .insert({
      draft_id: draft.id,
      brand_id: draft.brandId,
      organization_id: draft.organizationId,
      token_hash: hashShareToken(token),
      created_by: user?.id ?? null,
      created_at: now.toISOString(),
      expires_at: expiresAt.toISOString(),
    })
    .select('id, created_at, expires_at, revoked_at')
    .single();
  if (error) throw new Error(error.message);
  await logShareLink('created', {
    id: data.id,
    brandId: draft.brandId,
    actorId: user?.id ?? null,
    kind: 'content',
    title: draft.title,
    days,
  });
  return { ok: true, path: `${SHARE_CONTENT_PATH}/${token}`, link: linkOf(data) };
}

/** Turns a link off for good; false for one not found on a draft the person manages. */
export async function revokeDraftShareLink(id: string, linkId: string): Promise<boolean> {
  await assertWritable();
  if (!z.guid().safeParse(linkId).success) return false;
  const supabase = await createClient();
  const draft = await managedDraft(supabase, id);
  if (!draft) return false;
  await assertWritable({ brandId: draft.brandId });
  const { data, error } = await (await admin())
    .from('content_share_links')
    .update({ revoked_at: new Date().toISOString() })
    .eq('id', linkId)
    .eq('draft_id', draft.id)
    .is('revoked_at', null)
    .select('id');
  if (error) throw new Error(error.message);
  if (!data?.length) return false;
  await logShareLink('revoked', {
    id: linkId,
    brandId: draft.brandId,
    actorId: await sessionActorId(supabase),
    kind: 'content',
    title: draft.title,
  });
  return true;
}

/**
 * The client's answers on a draft, newest first, as the member may read
 * them (00606's policy follows the draft's own): none for a draft they
 * can't read.
 */
export async function getDraftClientReviews(id: string): Promise<ClientReview[]> {
  if (!draftId.safeParse(id).success) return [];
  const supabase = await createClient();
  const { data, error } = await supabase
    .from('content_client_reviews')
    .select('id, decision, comment, reviewer_name, created_at')
    .eq('draft_id', id)
    .order('created_at', { ascending: false })
    .limit(LIST_LIMIT);
  if (error) throw new Error(error.message);
  return (data ?? []).flatMap((row) =>
    isClientDecision(row.decision)
      ? [
          {
            id: row.id,
            decision: row.decision,
            comment: row.comment,
            reviewerName: row.reviewer_name,
            createdAt: row.created_at,
          },
        ]
      : [],
  );
}
