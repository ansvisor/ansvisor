/**
 * Handing a brand over to another account (00830): what the staff's page and
 * its server actions share. The move itself is the database's
 * move_brand_to_organization, all or nothing.
 */

/** Why a move or an invitation was refused, as the page words it. */
export const BRAND_MOVE_REFUSALS = [
  'invalid',
  'not_found',
  'name_mismatch',
  'account_not_found',
  'same_account',
  'demo_brand',
  'pitch_project',
  'busy_tracking',
  'busy_jobs',
  'busy_simulation',
  'invalid_email',
  'already_invited',
  'has_members',
  'already_member',
] as const;
export type BrandMoveRefusal = (typeof BRAND_MOVE_REFUSALS)[number];

/** Where the brand goes: an account that exists, or a new one made for it. */
export type BrandMoveTarget =
  | { kind: 'existing'; organizationId: string }
  | { kind: 'new'; name: string };

export type BrandMoveResult =
  | { ok: true; organizationId: string; returned: boolean }
  | { ok: false; reason: BrandMoveRefusal };

/** What the database's function answers. */
export interface MoveAnswer {
  ok: boolean;
  reason?: string;
  busy?: string;
  returned?: boolean;
}

/** The database's refusal as the page's: a busy brand says with what. */
export function refusalOf(answer: MoveAnswer): BrandMoveRefusal {
  if (answer.reason === 'busy') {
    if (answer.busy === 'tracking') return 'busy_tracking';
    return answer.busy === 'simulation' ? 'busy_simulation' : 'busy_jobs';
  }
  return (BRAND_MOVE_REFUSALS as readonly string[]).includes(answer.reason ?? '')
    ? (answer.reason as BrandMoveRefusal)
    : 'invalid';
}

export const MAX_ACCOUNT_NAME = 100;

/** The new account's name as saved, or null when it can't be one. */
export function accountNameOf(raw: unknown): string | null {
  const name = typeof raw === 'string' ? raw.trim().replace(/\s+/g, ' ') : '';
  return name !== '' && name.length <= MAX_ACCOUNT_NAME ? name : null;
}

/** An e-mail address as invitations keep it, or null. */
export function inviteEmailOf(raw: unknown): string | null {
  const email = typeof raw === 'string' ? raw.trim().toLowerCase() : '';
  return email.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? email : null;
}
