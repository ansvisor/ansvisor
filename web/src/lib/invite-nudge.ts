/**
 * "Share this with a teammate" (#3809): a small popup the first time a
 * workspace has something worth showing a colleague, with one e-mail field
 * that invites them through the member invite (inviteMember). Plain module:
 * the key it hides under, its timing and the finding it names.
 *
 * Who sees it is the server's call (readInviteNudge): an Admin, or a Manager
 * whose custom role holds `members`, in a workspace that isn't read-only, on
 * a brand that isn't the demo, with a seat left. Shown once per person: as it
 * opens it hides itself for INVITE_NUDGE_SNOOZE_DAYS on that brand (Not now
 * is the same), and the ×, Don't show again or a sent invite hide it for good. A
 * hide on any of the person's brands holds for all of them.
 */

import { readHidden } from '@/lib/user-brand-state';

/** The key in user_brand_state.hidden (00529) the popup hides under. */
export const INVITE_NUDGE_KEY = 'invite-teammate';

/** How long Not now (and an unanswered popup) keeps it away. */
export const INVITE_NUDGE_SNOOZE_DAYS = 14;

/**
 * Never on the first page someone opens: the popup is asked for after they
 * move to another page, or after this long on the first one.
 */
export const INVITE_NUDGE_FIRST_PAGE_MS = 45_000;

/** How far back the answers are read for a competitor ahead, and how many at most. */
export const INVITE_NUDGE_ANSWER_DAYS = 7;
export const INVITE_NUDGE_MAX_ANSWERS = 500;

/** What was found, for the popup's first line. */
export type InviteFinding =
  | { kind: 'rival'; rival: string; prompts: number }
  | { kind: 'lost'; prompts: number }
  | { kind: 'visit'; platform: string | null };

/** When Not now (or the popup opening) lets it show again. */
export function inviteNudgeSnoozeUntil(now: Date): Date {
  return new Date(now.getTime() + INVITE_NUDGE_SNOOZE_DAYS * 24 * 60 * 60 * 1000);
}

/**
 * Whether the popup is hidden for the person at `now`: the key hidden on any
 * of their brands, for good or until a time still ahead. Each value is a
 * user_brand_state.hidden column as read.
 */
export function inviteNudgeHidden(hiddenColumns: readonly unknown[], now: Date): boolean {
  return hiddenColumns.some((column) => INVITE_NUDGE_KEY in readHidden(column, now));
}

/**
 * The finding the popup names, most telling first: a competitor ahead of the
 * brand on a prompt, then a prompt lost this week, then an AI visit. Null
 * with none of them.
 */
export function pickInviteFinding(facts: {
  topRival: { name: string; promptIds: readonly string[] } | null;
  lostPrompts: number;
  firstVisit: { platform: string | null } | null;
}): InviteFinding | null {
  const rival = facts.topRival;
  if (rival && rival.name.trim() && rival.promptIds.length > 0) {
    return { kind: 'rival', rival: rival.name.trim(), prompts: rival.promptIds.length };
  }
  if (facts.lostPrompts > 0) return { kind: 'lost', prompts: facts.lostPrompts };
  if (facts.firstVisit) return { kind: 'visit', platform: facts.firstVisit.platform };
  return null;
}

/**
 * Whether the popup may be asked for yet: never on the first page someone
 * opens, only once they moved on or stayed INVITE_NUDGE_FIRST_PAGE_MS there.
 */
export function inviteNudgeMayAsk(pagesSeen: number, msOnFirstPage: number): boolean {
  return pagesSeen > 1 || msOnFirstPage >= INVITE_NUDGE_FIRST_PAGE_MS;
}
