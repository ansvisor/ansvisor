/**
 * Settings › Account › Delete account (owner decisions, 2026-12-07):
 *   - the workspace's only person: the subscription is cancelled at once (no
 *     refund) and the workspace is deleted with all its data, then them
 *   - with others in the workspace: only their account goes, unless they are
 *     its last Admin, who first makes someone else an Admin
 *   - confirmed by typing their e-mail
 */

export type DeletionKind = 'alone' | 'leave' | 'last_admin';

export interface WorkspaceMember {
  id: string;
  role: string | null;
}

/** What deleting `selfId`'s account does, from their workspace's people. */
export function deletionKind(members: WorkspaceMember[], selfId: string): DeletionKind {
  const others = members.filter((m) => m.id !== selfId);
  if (others.length === 0) return 'alone';
  const self = members.find((m) => m.id === selfId);
  if (self?.role === 'admin' && !others.some((m) => m.role === 'admin')) return 'last_admin';
  return 'leave';
}

/** Whether the typed e-mail is the account's, ignoring case and spaces around it. */
export function emailConfirms(typed: string, email: string | null | undefined): boolean {
  return Boolean(email) && typed.trim().toLowerCase() === email!.trim().toLowerCase();
}

/** A subscription Stripe still bills, to cancel before the workspace goes. */
export function billsStill(status: string | null | undefined): boolean {
  return status !== 'canceled' && status !== 'incomplete_expired';
}
