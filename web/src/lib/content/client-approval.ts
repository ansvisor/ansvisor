/**
 * Client approval for Content drafts (00606), the parts the browser needs
 * too: what a client can answer, how long their words may be, and where a
 * shared draft opens. The token and its hash stay on the server
 * (lib/content/share-link.ts).
 *
 * A client's answer sits beside the draft's own status (draft, in review,
 * ready, published) and never changes it: the latest answer is the draft's
 * client approval.
 */

/** What a client answers on a shared draft. */
export const CLIENT_DECISIONS = ['approved', 'changes_requested'] as const;
export type ClientDecision = (typeof CLIENT_DECISIONS)[number];

export function isClientDecision(value: unknown): value is ClientDecision {
  return (CLIENT_DECISIONS as readonly unknown[]).includes(value);
}

/** The longest comment a client may leave (content_client_reviews.comment). */
export const CLIENT_COMMENT_MAX = 2000;

/** The longest name a client may give (content_client_reviews.reviewer_name). */
export const CLIENT_NAME_MAX = 80;

/** Where a shared draft opens: `${SHARE_CONTENT_PATH}/<token>`. */
export const SHARE_CONTENT_PATH = '/share/content';

/** A client's answer as the public page shows it back to them. */
export interface ClientAnswer {
  decision: ClientDecision;
  createdAt: string;
}

/** A client's answer as the editor lists it, newest first. */
export interface ClientReview {
  id: string;
  decision: ClientDecision;
  comment: string;
  /** The name they gave, if any: never an e-mail or other contact details. */
  reviewerName: string | null;
  createdAt: string;
}

/** A draft's client approval, as the editor and the Library show it: its latest answer. */
export interface ClientApproval {
  decision: ClientDecision;
  at: string;
}

/**
 * Each draft's latest answer, from answers read newest first: the first a
 * draft has is its approval. Answers with a decision not ours are skipped.
 */
export function latestApprovals(
  answers: readonly { draft_id: string; decision: string; created_at: string }[],
): Map<string, ClientApproval> {
  const latest = new Map<string, ClientApproval>();
  for (const answer of answers) {
    if (latest.has(answer.draft_id) || !isClientDecision(answer.decision)) continue;
    latest.set(answer.draft_id, { decision: answer.decision, at: answer.created_at });
  }
  return latest;
}
