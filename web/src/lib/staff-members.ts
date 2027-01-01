/**
 * The people in an account, as its staff page lists them (00837), and why
 * taking one out was refused. Plain module: the page and the action share it.
 */

export const MEMBER_ROLES = ['admin', 'manager', 'analyst', 'agency_partner'] as const;
export type MemberRole = (typeof MEMBER_ROLES)[number];

export interface AccountMember {
  id: string;
  name: string | null;
  email: string | null;
  role: MemberRole;
}

/** An invitation nobody has accepted yet. */
export interface WaitingInvitation {
  id: string;
  email: string;
  role: MemberRole;
}

/** `self`: staff can't take themself out of their own account here. */
export type MemberRemovalRefusal = 'invalid' | 'not_found' | 'self' | 'mismatch';
export type MemberRemovalResult = { ok: true } | { ok: false; reason: MemberRemovalRefusal };

/** What staff type to take someone out: their e-mail, else their name, else their id. */
export const memberLabel = (member: Pick<AccountMember, 'id' | 'name' | 'email'>): string =>
  member.email?.trim() || member.name?.trim() || member.id;

/** Whether the typed text names that person, in any letter case. */
export const namesMember = (
  typed: unknown,
  member: Pick<AccountMember, 'id' | 'name' | 'email'>,
): boolean =>
  typeof typed === 'string' && typed.trim().toLowerCase() === memberLabel(member).toLowerCase();

/**
 * Whether staff may invite an admin: into an account nobody runs (empty, or
 * left without an admin), or one a brand was handed over to. Any other
 * customer invites their own people.
 */
export const mayInviteAdmin = (
  members: readonly Pick<AccountMember, 'role'>[],
  handedOver: boolean,
): boolean => handedOver || !members.some((member) => member.role === 'admin');
