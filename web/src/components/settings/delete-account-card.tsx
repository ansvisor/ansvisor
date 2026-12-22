'use client';

import { useEffect, useState } from 'react';
import { useTranslations } from 'next-intl';
import { Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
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
import { createClient } from '@/lib/supabase/client';
import { deleteMyAccount, getAccountDeletionKind } from '@/lib/actions/account';
import { emailConfirms, type DeletionKind } from '@/lib/account/delete-account';

/**
 * Settings › Account › Delete account. Says what goes (the whole workspace
 * when the person is its only one, else only their account), stays closed
 * for a workspace's last Admin while others are in it, and deletes once
 * the person types their e-mail. Then they are signed out.
 */
export function DeleteAccountCard({ email }: { email: string }) {
  const t = useTranslations('settings.deleteAccount');
  const [kind, setKind] = useState<DeletionKind | null>(null);
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    getAccountDeletionKind()
      .then(setKind)
      .catch(() => setKind(null));
  }, []);

  const note =
    kind === 'alone' ? t('aloneNote') : kind === 'leave' ? t('leaveNote') : t('lastAdminNote');

  async function confirm() {
    setBusy(true);
    setError(null);
    try {
      const res = await deleteMyAccount(typed);
      if ('error' in res) {
        setError(
          res.code === 'email_mismatch'
            ? t('emailMismatch')
            : res.code === 'last_admin'
              ? t('lastAdminNote')
              : res.code === 'billing'
                ? t('billing')
                : t('failed'),
        );
        if (res.code === 'last_admin') setKind('last_admin');
        return;
      }
      await createClient()
        .auth.signOut()
        .catch(() => {});
      window.location.assign('/sign-in');
    } catch {
      setError(t('failed'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card className="mt-6 border-destructive/40">
      <CardHeader>
        <CardTitle>{t('title')}</CardTitle>
        <CardDescription>{t('description')}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {kind && <p className="text-sm text-muted-foreground">{note}</p>}
        <Button
          variant="outline"
          className="text-destructive hover:text-destructive"
          disabled={!kind || kind === 'last_admin'}
          onClick={() => {
            setTyped('');
            setError(null);
            setOpen(true);
          }}
        >
          {t('button')}
        </Button>
      </CardContent>

      <Dialog open={open} onOpenChange={(next) => !busy && setOpen(next)}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>{t('dialogTitle')}</DialogTitle>
            <DialogDescription>{note}</DialogDescription>
          </DialogHeader>
          <div className="space-y-2">
            <Label htmlFor="delete-account-email">{t('confirmLabel', { email })}</Label>
            <Input
              id="delete-account-email"
              type="email"
              autoComplete="off"
              value={typed}
              onChange={(e) => setTyped(e.target.value)}
            />
            {error && (
              <p role="alert" className="text-sm text-destructive">
                {error}
              </p>
            )}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)} disabled={busy}>
              {t('cancel')}
            </Button>
            <Button
              variant="destructive"
              onClick={confirm}
              disabled={busy || !emailConfirms(typed, email)}
            >
              {busy && <Loader2 className="me-2 h-4 w-4 animate-spin" />}
              {busy ? t('deleting') : t('confirmButton')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  );
}
