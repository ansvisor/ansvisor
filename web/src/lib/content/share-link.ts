import type { SupabaseClient } from '@supabase/supabase-js';
import sanitizeHtml from 'sanitize-html';
import { ALLOWED_ATTRIBUTES, ALLOWED_TAGS, DEMOTED_HEADINGS, cleanHref } from './html-allowlist';
import { isClientDecision, type ClientAnswer } from './client-approval';
import { hashShareToken, isShareToken } from '@/lib/reports/share-link';

/**
 * Client approval links (00606): a link to one Content draft that a client
 * opens without signing in, to approve it or ask for changes. Tokens are
 * made and hashed as report share links' (lib/reports/share-link.ts): 24
 * random bytes shown once in the link, only their SHA-256 kept.
 *
 * Everything here reads with the service role, so every read is held to the
 * link the token's hash found: its draft, in its brand, in its organization.
 * A mismatch anywhere is "not found", as is a link turned off or past its
 * date and a draft archived or gone.
 */

/** The public requests (page views and answers) one link takes a minute. */
export const SHARE_LINK_REQUESTS_PER_MINUTE = 60;
const WINDOW_SECONDS = 60;

/** The answers one link takes an hour: a client answers once or twice, not in bulk. */
export const SHARE_LINK_ANSWERS_PER_HOUR = 10;
const HOUR_MS = 60 * 60 * 1000;

/** A shared draft, as its link opens it. */
export interface SharedDraft {
  linkId: string;
  draftId: string;
  brandId: string;
  organizationId: string;
  title: string;
  /** The page, cleaned again for a page anyone with the link opens. */
  html: string;
  expiresAt: string;
  /** The last answer given through this link; null before the first. */
  answer: ClientAnswer | null;
}

/**
 * The draft's page for the public page: the editor's allow-list (no script,
 * event handler or javascript: link), with no schema or HTML blocks, and
 * links that open in a new tab and send no referrer. Stored HTML is
 * untrusted (sanitize-draft-html.ts says why), so it is cleaned here again.
 */
export function cleanSharedDraftHtml(html: string): string {
  return sanitizeHtml(html, {
    allowedTags: ALLOWED_TAGS,
    allowedAttributes: { ...ALLOWED_ATTRIBUTES, a: ['href', 'target', 'rel'] },
    allowedSchemes: ['http', 'https', 'mailto'],
    allowedSchemesByTag: { img: ['http', 'https'] },
    allowProtocolRelative: false,
    transformTags: {
      ...Object.fromEntries(DEMOTED_HEADINGS.map((tag) => [tag, 'h3'])),
      a: (tagName, attribs) => {
        const href = cleanHref(attribs.href ?? '');
        const kept: sanitizeHtml.Attributes = href
          ? { href, target: '_blank', rel: 'noopener noreferrer nofollow' }
          : {};
        return { tagName, attribs: kept };
      },
    },
    exclusiveFilter: (frame) => frame.tag === 'img' && !frame.attribs.src,
  });
}

type Db = SupabaseClient;

const adminDb = async (): Promise<Db> => (await import('@/lib/supabase/admin')).supabaseAdmin;

/** A live link by its token: null for a token not ours, unknown, turned off or past its date. */
async function liveLink(db: Db, token: string, now: Date) {
  if (!isShareToken(token)) return null;
  const { data: link, error } = await db
    .from('content_share_links')
    .select('id, draft_id, brand_id, organization_id, expires_at, revoked_at')
    .eq('token_hash', hashShareToken(token))
    .maybeSingle();
  if (error) throw new Error(`Could not read the share link: ${error.message}`);
  if (!link || link.revoked_at || Date.parse(link.expires_at) <= now.getTime()) return null;
  return {
    id: link.id as string,
    draftId: link.draft_id as string,
    brandId: link.brand_id as string,
    organizationId: link.organization_id as string,
    expiresAt: link.expires_at as string,
  };
}

/**
 * The draft a share link opens, read with the service role: null for a link
 * that doesn't work (liveLink), and for a draft that is archived, gone, or
 * no longer in the link's brand and organization (an inner join on its
 * brand's organization).
 */
export async function readSharedDraft(
  token: string,
  { db, now = new Date() }: { db?: Db; now?: Date } = {},
): Promise<SharedDraft | null> {
  const client = db ?? (await adminDb());
  const link = await liveLink(client, token, now);
  if (!link) return null;

  const [draftRead, answerRead] = await Promise.all([
    client
      .from('content_drafts')
      .select('id, title, body_html, archived_at, brands!inner(organization_id)')
      .eq('id', link.draftId)
      .eq('brand_id', link.brandId)
      .eq('brands.organization_id', link.organizationId)
      .maybeSingle(),
    client
      .from('content_client_reviews')
      .select('decision, created_at')
      .eq('link_id', link.id)
      .eq('draft_id', link.draftId)
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle(),
  ]);
  if (draftRead.error)
    throw new Error(`Could not read the shared draft: ${draftRead.error.message}`);
  if (answerRead.error) throw new Error(`Could not read the answer: ${answerRead.error.message}`);
  const draft = draftRead.data;
  if (!draft || draft.archived_at) return null;

  const last = answerRead.data;
  return {
    linkId: link.id,
    draftId: link.draftId,
    brandId: link.brandId,
    organizationId: link.organizationId,
    title: String(draft.title ?? ''),
    html: cleanSharedDraftHtml(String(draft.body_html ?? '')),
    expiresAt: link.expiresAt,
    answer:
      last && isClientDecision(last.decision)
        ? { decision: last.decision, createdAt: last.created_at as string }
        : null,
  };
}

export type ShareLinkHit = { ok: true } | { ok: false; retryAfterSeconds: number };

/**
 * Counts one public request (a page view or an answer) for the link and
 * says whether it is over SHARE_LINK_REQUESTS_PER_MINUTE. Counted in
 * Postgres (content_share_link_hit), as a counter in memory would be per
 * serverless instance. When the count can't be read the request goes
 * through, as the MCP limiter's does: the limiter never takes the page down.
 */
export async function hitShareLink(db: Db, linkId: string): Promise<ShareLinkHit> {
  try {
    const { data, error } = await db.rpc('content_share_link_hit', {
      p_link_id: linkId,
      p_window_seconds: WINDOW_SECONDS,
    });
    if (error) throw error;
    const row = (Array.isArray(data) ? data[0] : data) as
      | { hit_count?: number; retry_after_seconds?: number }
      | null
      | undefined;
    const count = Number(row?.hit_count);
    if (!Number.isFinite(count)) throw new Error('content_share_link_hit returned no count');
    if (count <= SHARE_LINK_REQUESTS_PER_MINUTE) return { ok: true };
    const retry = Number(row?.retry_after_seconds);
    return {
      ok: false,
      retryAfterSeconds: Number.isFinite(retry) && retry > 0 ? Math.ceil(retry) : WINDOW_SECONDS,
    };
  } catch (err) {
    console.error('[content-share] Could not count the request, letting it through:', err);
    return { ok: true };
  }
}

/** Whether the link took SHARE_LINK_ANSWERS_PER_HOUR answers in the hour before `now`. */
export async function answersFull(db: Db, linkId: string, now: Date): Promise<boolean> {
  const { count, error } = await db
    .from('content_client_reviews')
    .select('id', { count: 'exact', head: true })
    .eq('link_id', linkId)
    .gte('created_at', new Date(now.getTime() - HOUR_MS).toISOString());
  if (error) throw new Error(`Could not count the link's answers: ${error.message}`);
  return (count ?? 0) >= SHARE_LINK_ANSWERS_PER_HOUR;
}
