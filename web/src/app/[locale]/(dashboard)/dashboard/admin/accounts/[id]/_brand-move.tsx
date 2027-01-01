'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { Check, Lock } from 'lucide-react';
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
import { SEGMENT_OFF, SEGMENT_ON } from '@/components/ui/segmented';
import { useRouter } from '@/i18n/navigation';
import { findAccountToMoveTo, inviteAccountAdmin, moveBrand } from '@/lib/actions/staff-brand-move';
import { MAX_ACCOUNT_NAME, accountNameOf, inviteEmailOf } from '@/lib/staff-brand-move';
import { cn } from '@/lib/utils';

const MOVES = ['prompts', 'content', 'history'] as const;
const STAYS = ['chats', 'notes', 'connections', 'links'] as const;

/**
 * Hands a brand over to another account (00830), from its row on the staff's
 * account page: to a new account made for the customer, or one that exists.
 * Says what goes and what stays, and asks for the brand's name.
 */
export function BrandMoveDialog({
  accountId,
  brand,
  onClose,
}: {
  accountId: string;
  brand: { id: string; name: string };
  onClose: () => void;
}) {
  const t = useTranslations('staffAccounts.move');
  const tConfirm = useTranslations('staffAccounts.confirm');
  const tErrors = useTranslations('staffAccounts.errors');
  const router = useRouter();
  const [kind, setKind] = useState<'new' | 'existing'>('new');
  const [name, setName] = useState(brand.name.slice(0, MAX_ACCOUNT_NAME));
  const [query, setQuery] = useState('');
  const [found, setFound] = useState<{ id: string; name: string; ownerEmail: string | null }>();
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const ready =
    (kind === 'new' ? accountNameOf(name) !== null : found !== undefined) &&
    typed.trim() === brand.name.trim();
  const failed = (err: unknown) =>
    tErrors('failed', { error: err instanceof Error ? err.message : String(err) });

  async function find() {
    setBusy(true);
    setError(null);
    setFound(undefined);
    try {
      const account = await findAccountToMoveTo(query);
      if (account) setFound(account);
      else setError(t('noneFound'));
    } catch (err) {
      setError(failed(err));
    } finally {
      setBusy(false);
    }
  }

  async function confirm() {
    if (!ready) return;
    setBusy(true);
    setError(null);
    try {
      const result = await moveBrand(
        accountId,
        brand.id,
        kind === 'new' ? { kind, name } : { kind, organizationId: (found as { id: string }).id },
        typed,
      );
      if (!result.ok) {
        setError(t(`refused.${result.reason}`));
        return;
      }
      toast.success(t(result.returned ? 'doneBack' : 'done', { brand: brand.name }));
      router.push(`/dashboard/admin/accounts/${result.organizationId}`);
      onClose();
    } catch (err) {
      setError(failed(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open onOpenChange={(open) => !open && !busy && onClose()}>
      <DialogContent
        className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-xl"
        data-slot="staff-brand-move-dialog"
      >
        <DialogHeader>
          <DialogTitle>{t('title', { brand: brand.name })}</DialogTitle>
          <DialogDescription>{t('intro')}</DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <div
            role="group"
            aria-label={t('target')}
            className="inline-flex rounded-lg border bg-card p-0.5"
          >
            {(['new', 'existing'] as const).map((value) => (
              <button
                key={value}
                type="button"
                aria-pressed={kind === value}
                data-target={value}
                className={cn(
                  'rounded-md px-3 py-1.5 text-sm',
                  kind === value ? SEGMENT_ON : SEGMENT_OFF,
                )}
                onClick={() => {
                  setKind(value);
                  setError(null);
                }}
              >
                {t(value === 'new' ? 'newAccount' : 'existingAccount')}
              </button>
            ))}
          </div>

          {kind === 'new' ? (
            <div className="space-y-1.5">
              <Label htmlFor="staff-move-name">{t('accountName')}</Label>
              <Input
                id="staff-move-name"
                value={name}
                maxLength={MAX_ACCOUNT_NAME}
                onChange={(e) => setName(e.target.value)}
              />
              <p className="text-xs text-muted-foreground">{t('newHint')}</p>
            </div>
          ) : (
            <div className="space-y-1.5">
              <Label htmlFor="staff-move-find">{t('findAccount')}</Label>
              <div className="flex gap-2">
                <Input
                  id="staff-move-find"
                  value={query}
                  onChange={(e) => {
                    setQuery(e.target.value);
                    setFound(undefined);
                  }}
                />
                <Button
                  type="button"
                  variant="outline"
                  disabled={busy || query.trim() === ''}
                  onClick={() => void find()}
                >
                  {t('find')}
                </Button>
              </div>
              {found && (
                <p className="text-sm" data-slot="staff-move-found">
                  <span className="font-medium">{found.name}</span>
                  {found.ownerEmail && (
                    <span className="text-muted-foreground"> · {found.ownerEmail}</span>
                  )}
                </p>
              )}
            </div>
          )}

          <div className="grid gap-4 rounded-lg border p-4 sm:grid-cols-2">
            <div>
              <p className="text-sm font-medium">{t('movesTitle')}</p>
              <ul className="mt-2 space-y-1.5 text-sm text-muted-foreground">
                {MOVES.map((key) => (
                  <li key={key} className="flex gap-2">
                    <Check
                      className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400"
                      aria-hidden
                    />
                    {t(`moves.${key}`)}
                  </li>
                ))}
              </ul>
            </div>
            <div>
              <p className="text-sm font-medium">{t('staysTitle')}</p>
              <ul className="mt-2 space-y-1.5 text-sm text-muted-foreground">
                {STAYS.map((key) => (
                  <li key={key} className="flex gap-2">
                    <Lock className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
                    {t(`stays.${key}`)}
                  </li>
                ))}
              </ul>
            </div>
          </div>
          <p className="text-sm text-muted-foreground">{t('pausedNote')}</p>

          <div className="space-y-1.5">
            <Label htmlFor="staff-move-confirm">{t('typeName', { brand: brand.name })}</Label>
            <Input
              id="staff-move-confirm"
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
            disabled={busy || !ready}
            data-action="staff-brand.move-confirm"
            onClick={() => void confirm()}
          >
            {busy ? tConfirm('working') : t('confirm')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Invites an admin: an account's first person, or one more where staff may (mayInviteAdmin). */
export function InviteAdminCard({ accountId, empty }: { accountId: string; empty: boolean }) {
  const t = useTranslations('staffAccounts.move');
  const tErrors = useTranslations('staffAccounts.errors');
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState<{ emailSent: boolean; inviteLink: string } | null>(null);

  async function send() {
    setBusy(true);
    setError(null);
    try {
      const result = await inviteAccountAdmin(accountId, email);
      if (!result.ok) {
        setError(t(`refused.${result.reason}`));
        return;
      }
      setSent(result);
    } catch (err) {
      setError(tErrors('failed', { error: err instanceof Error ? err.message : String(err) }));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card data-slot="staff-invite-admin">
      <CardHeader>
        <CardTitle>{t('inviteTitle')}</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        <p className="text-sm text-muted-foreground">
          {t(empty ? 'inviteBody' : 'inviteMoreBody')}
        </p>
        <div className="flex max-w-xl flex-wrap gap-2">
          <Input
            type="email"
            className="min-w-56 flex-1"
            aria-label={t('inviteEmail')}
            placeholder={t('inviteEmail')}
            value={email}
            onChange={(e) => {
              setEmail(e.target.value);
              setSent(null);
            }}
          />
          <Button
            type="button"
            disabled={busy || inviteEmailOf(email) === null}
            data-action="staff-invite-admin.send"
            onClick={() => void send()}
          >
            {t(sent ? 'inviteAgain' : 'inviteSend')}
          </Button>
        </div>
        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}
        {sent && (
          <div className="max-w-xl space-y-1.5 text-sm" role="status">
            <p>{t(sent.emailSent ? 'inviteSent' : 'inviteNotSent')}</p>
            <Input
              readOnly
              aria-label={t('inviteLink')}
              value={sent.inviteLink}
              onFocus={(e) => e.target.select()}
            />
          </div>
        )}
      </CardContent>
    </Card>
  );
}
