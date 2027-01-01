'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useRouter } from '@/i18n/navigation';
import { cancelAccountInvitation, removeAccountMember } from '@/lib/actions/staff-members';
import {
  memberLabel,
  namesMember,
  type AccountMember,
  type WaitingInvitation,
} from '@/lib/staff-members';

/**
 * The people in an account, on its staff page (00837), each with Remove: for
 * one who left the company or whose login was taken over. Invitations nobody
 * has accepted yet follow, each with Cancel.
 */
export function MembersCard({
  accountId,
  accountName,
  members,
  invitations,
  companySignIn,
}: {
  accountId: string;
  accountName: string;
  members: AccountMember[];
  invitations: WaitingInvitation[];
  /** It has a company sign-in (SSO), which lets its people back in. */
  companySignIn: boolean;
}) {
  const t = useTranslations('staffAccounts.members');
  const tRole = useTranslations('settings');
  const tErrors = useTranslations('staffAccounts.errors');
  const router = useRouter();
  const [removing, setRemoving] = useState<AccountMember | null>(null);
  const [canceling, setCanceling] = useState<string | null>(null);

  async function cancel({ id, email }: WaitingInvitation) {
    setCanceling(id);
    try {
      if (await cancelAccountInvitation(accountId, id)) {
        toast.success(t('inviteCanceled', { person: email }));
      } else {
        toast.error(t('inviteGone'));
      }
      router.refresh();
    } catch (err) {
      toast.error(tErrors('failed', { error: err instanceof Error ? err.message : String(err) }));
    } finally {
      setCanceling(null);
    }
  }

  return (
    <Card data-slot="staff-members">
      <CardHeader>
        <CardTitle>{t('title')}</CardTitle>
      </CardHeader>
      <CardContent>
        <ul className="divide-y">
          {members.map((member) => (
            <li
              key={member.id}
              data-member-id={member.id}
              className="flex items-center gap-3 py-2.5 first:pt-0 last:pb-0"
            >
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium" title={memberLabel(member)}>
                  {memberLabel(member)}
                </p>
                <p className="truncate text-xs text-muted-foreground">
                  {[member.email ? member.name?.trim() : null, tRole(`team_role_${member.role}`)]
                    .filter(Boolean)
                    .join(' · ')}
                </p>
              </div>
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="shrink-0"
                aria-label={t('removeLabel', { person: memberLabel(member) })}
                data-action="staff-member.remove"
                onClick={() => setRemoving(member)}
              >
                {t('remove')}
              </Button>
            </li>
          ))}
          {invitations.map((invitation) => (
            <li
              key={invitation.id}
              data-invitation-id={invitation.id}
              className="flex items-center gap-3 py-2.5 first:pt-0 last:pb-0"
            >
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm text-muted-foreground" title={invitation.email}>
                  {invitation.email}
                </p>
                <p className="truncate text-xs text-muted-foreground">
                  {[t('waiting'), tRole(`team_role_${invitation.role}`)].join(' · ')}
                </p>
              </div>
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="shrink-0"
                disabled={canceling !== null}
                aria-label={t('cancelInviteLabel', { person: invitation.email })}
                data-action="staff-invitation.cancel"
                onClick={() => void cancel(invitation)}
              >
                {t('cancelInvite')}
              </Button>
            </li>
          ))}
        </ul>
      </CardContent>
      {removing && (
        <RemoveMemberDialog
          accountId={accountId}
          accountName={accountName}
          member={removing}
          lastAdmin={
            removing.role === 'admin' &&
            !members.some((other) => other.id !== removing.id && other.role === 'admin')
          }
          companySignIn={companySignIn}
          onClose={() => setRemoving(null)}
        />
      )}
    </Card>
  );
}

function RemoveMemberDialog({
  accountId,
  accountName,
  member,
  lastAdmin,
  companySignIn,
  onClose,
}: {
  accountId: string;
  accountName: string;
  member: AccountMember;
  lastAdmin: boolean;
  companySignIn: boolean;
  onClose: () => void;
}) {
  const t = useTranslations('staffAccounts.members');
  const tConfirm = useTranslations('staffAccounts.confirm');
  const tErrors = useTranslations('staffAccounts.errors');
  const router = useRouter();
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const person = memberLabel(member);

  async function confirm() {
    setBusy(true);
    setError(null);
    try {
      const result = await removeAccountMember(accountId, member.id, typed);
      if (!result.ok) {
        setError(t(`refused.${result.reason}`));
        return;
      }
      toast.success(t('done', { person }));
      onClose();
      router.refresh();
    } catch (err) {
      setError(tErrors('failed', { error: err instanceof Error ? err.message : String(err) }));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open onOpenChange={(open) => !open && !busy && onClose()}>
      <DialogContent data-slot="staff-member-remove-dialog">
        <DialogHeader>
          <DialogTitle className="break-words pe-8 leading-snug">
            {t('removeTitle', { person, account: accountName })}
          </DialogTitle>
          <DialogDescription>{t('removeBody')}</DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <p className="text-sm text-muted-foreground">{t('takenOver')}</p>
          {(lastAdmin || companySignIn) && (
            <div className="space-y-1.5 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200">
              {lastAdmin && <p data-note="last-admin">{t('lastAdmin')}</p>}
              {companySignIn && <p data-note="company-sign-in">{t('companySignIn')}</p>}
            </div>
          )}
          <div className="space-y-1.5">
            <Label htmlFor="staff-member-confirm" className="break-all">
              {t('typePerson', { person })}
            </Label>
            <Input
              id="staff-member-confirm"
              autoComplete="off"
              value={typed}
              onChange={(e) => setTyped(e.target.value)}
            />
          </div>
          {error && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
        </div>
        <DialogFooter>
          <Button type="button" variant="outline" disabled={busy} onClick={onClose}>
            {tConfirm('cancel')}
          </Button>
          <Button
            type="button"
            variant="destructive"
            disabled={busy || !namesMember(typed, member)}
            data-action="staff-member.remove-confirm"
            onClick={() => void confirm()}
          >
            {busy ? tConfirm('working') : t('remove')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
