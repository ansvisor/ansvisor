'use client';

import { useCallback, useEffect, useState } from 'react';
import { useFormatter, useTranslations } from 'next-intl';
import { Copy, Download, KeyRound, Loader2, Lock, ShieldCheck, Smartphone } from 'lucide-react';
import { toast } from 'sonner';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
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
import {
  createRecoveryCodes,
  getTwoFactorStatus,
  turnOffTwoFactor,
  type TwoFactorStatus,
} from '@/lib/actions/two-factor';
import { createClient } from '@/lib/supabase/client';
import { cn } from '@/lib/utils';

/** Profile's address that opens the set-up (after signing in with a recovery code). */
export const SETUP_PARAM = 'two-factor';

const CODE_FIELD = 'max-w-40 font-mono tracking-[0.3em]';

interface Enrollment {
  factorId: string;
  qrCode: string;
  secret: string;
}

/** The six digits typed, without spaces. */
const digits = (value: string) => value.replace(/\s/g, '');

/** Checks a code against the person's verified (or given) authenticator: the session becomes aal2. */
async function verifyTotp(code: string, factorId?: string): Promise<boolean> {
  const supabase = createClient();
  let id = factorId;
  if (!id) {
    const { data } = await supabase.auth.mfa.listFactors();
    id = data?.totp.find((f) => f.status === 'verified')?.id;
  }
  if (!id) return false;
  const { error } = await supabase.auth.mfa.challengeAndVerify({
    factorId: id,
    code: digits(code),
  });
  return !error;
}

/**
 * Settings › Profile › Two-factor authentication (#3482, the approved
 * mockup, 2026-12-23). Off: Turn on opens the set-up (scan the QR code,
 * enter the code, save the recovery codes). On: when it was added, the
 * recovery codes left with Regenerate, and Turn off (asks for a code),
 * which a workspace that requires two-factor doesn't offer.
 */
export function TwoFactorCard({ className }: { className?: string }) {
  const t = useTranslations('settings.twoFactor');
  const format = useFormatter();
  const [status, setStatus] = useState<TwoFactorStatus | null>(null);
  const [dialog, setDialog] = useState<'setup' | 'codes' | 'off' | null>(null);
  const [enrollment, setEnrollment] = useState<Enrollment | null>(null);
  const [code, setCode] = useState('');
  const [codes, setCodes] = useState<string[]>([]);
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    getTwoFactorStatus()
      .then(setStatus)
      .catch(() => setStatus(null));
  }, []);

  useEffect(load, [load]);

  /** Starts a set-up: drops an unfinished one, then asks Supabase for a new secret. */
  const startSetup = useCallback(async () => {
    setCode('');
    setError(null);
    setEnrollment(null);
    setDialog('setup');
    const supabase = createClient();
    try {
      const { data: factors } = await supabase.auth.mfa.listFactors();
      for (const factor of factors?.all ?? []) {
        if (factor.factor_type === 'totp' && factor.status !== 'verified') {
          await supabase.auth.mfa.unenroll({ factorId: factor.id });
        }
      }
      const { data, error: enrollError } = await supabase.auth.mfa.enroll({ factorType: 'totp' });
      if (enrollError || !data) throw enrollError ?? new Error('enroll');
      setEnrollment({ factorId: data.id, qrCode: data.totp.qr_code, secret: data.totp.secret });
    } catch {
      setError(t('errors.start'));
    }
  }, [t]);

  // Signing in with a recovery code comes back here to set up again.
  useEffect(() => {
    if (!status || status.enabled) return;
    const params = new URLSearchParams(window.location.search);
    if (params.get(SETUP_PARAM) !== 'setup') return;
    params.delete(SETUP_PARAM);
    const query = params.toString();
    window.history.replaceState(null, '', `${window.location.pathname}${query ? `?${query}` : ''}`);
    void startSetup();
  }, [status, startSetup]);

  async function cancelSetup() {
    if (enrollment) {
      await createClient()
        .auth.mfa.unenroll({ factorId: enrollment.factorId })
        .catch(() => {});
    }
    setEnrollment(null);
    setDialog(null);
  }

  async function newCodes(): Promise<boolean> {
    const result = await createRecoveryCodes();
    if (!result.ok) {
      setError(result.reason === 'code_needed' ? t('errors.codeNeeded') : t('errors.generic'));
      return false;
    }
    setCodes(result.codes);
    setSaved(false);
    return true;
  }

  async function confirmSetup() {
    if (!enrollment) return;
    setBusy(true);
    setError(null);
    try {
      if (!(await verifyTotp(code, enrollment.factorId))) {
        setError(t('errors.code'));
        return;
      }
      setEnrollment(null);
      if (await newCodes()) setDialog('codes');
      load();
    } catch {
      setError(t('errors.generic'));
    } finally {
      setBusy(false);
    }
  }

  async function regenerate() {
    setBusy(true);
    setError(null);
    try {
      if (await newCodes()) setDialog('codes');
      else toast.error(t('errors.codeNeeded'));
      load();
    } catch {
      toast.error(t('errors.generic'));
    } finally {
      setBusy(false);
    }
  }

  async function confirmTurnOff() {
    setBusy(true);
    setError(null);
    try {
      if (!(await verifyTotp(code))) {
        setError(t('errors.code'));
        return;
      }
      const result = await turnOffTwoFactor();
      if (!result.ok) {
        setError(result.reason === 'required' ? t('requiredNote') : t('errors.generic'));
        return;
      }
      setDialog(null);
      toast.success(t('turnedOff'));
      load();
    } catch {
      setError(t('errors.generic'));
    } finally {
      setBusy(false);
    }
  }

  async function copyCodes() {
    await navigator.clipboard.writeText(codes.join('\n'));
    toast.success(t('copied'));
  }

  function downloadCodes() {
    const blob = new Blob([`${t('fileHeading')}\n\n${codes.join('\n')}\n`], { type: 'text/plain' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'ansvisor-recovery-codes.txt';
    link.click();
    URL.revokeObjectURL(url);
  }

  const enabled = Boolean(status?.enabled);

  return (
    <Card className={className}>
      <CardHeader className="flex flex-row items-start justify-between gap-3">
        <div className="space-y-1">
          <CardTitle className="flex items-center gap-2">
            <ShieldCheck className="size-4" aria-hidden />
            {t('title')}
          </CardTitle>
          <CardDescription>{t('description')}</CardDescription>
        </div>
        {status && (
          <Badge
            variant="outline"
            className={cn(
              enabled
                ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400'
                : 'border-transparent bg-secondary text-secondary-foreground',
            )}
          >
            {enabled ? t('on') : t('off')}
          </Badge>
        )}
      </CardHeader>
      <CardContent className="space-y-4">
        {status === null ? (
          <Loader2 className="size-4 animate-spin text-muted-foreground" aria-hidden />
        ) : enabled ? (
          <>
            <div className="divide-y rounded-lg border">
              <Row
                icon={<Smartphone className="size-4" aria-hidden />}
                title={t('app')}
                detail={
                  status.addedAt
                    ? t('appAdded', {
                        date: format.dateTime(new Date(status.addedAt), { dateStyle: 'medium' }),
                      })
                    : ''
                }
              />
              <Row
                icon={<KeyRound className="size-4" aria-hidden />}
                title={t('recoveryCodes')}
                detail={t('codesLeft', { left: status.codesLeft, total: status.codesTotal })}
                action={
                  <Button variant="outline" onClick={regenerate} disabled={busy}>
                    {t('regenerate')}
                  </Button>
                }
              />
            </div>
            {status.required ? (
              <p className="flex items-start gap-1.5 text-sm text-muted-foreground">
                <Lock className="mt-0.5 size-3.5 shrink-0" aria-hidden />
                {t('requiredNote')}
              </p>
            ) : (
              <Button
                variant="outline"
                className="text-destructive hover:text-destructive"
                onClick={() => {
                  setCode('');
                  setError(null);
                  setDialog('off');
                }}
              >
                {t('turnOff')}
              </Button>
            )}
          </>
        ) : (
          <Button onClick={() => void startSetup()}>{t('turnOn')}</Button>
        )}
      </CardContent>

      {/* Set up: scan, then the code. */}
      <Dialog open={dialog === 'setup'} onOpenChange={(open) => !open && !busy && cancelSetup()}>
        <DialogContent className="sm:max-w-xl">
          <DialogHeader>
            <DialogTitle>{t('setupTitle')}</DialogTitle>
            <DialogDescription>{t('setupDescription')}</DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div className="flex flex-col gap-4 sm:flex-row sm:items-start">
              <div className="flex size-[148px] shrink-0 items-center justify-center rounded-lg border bg-white p-2.5">
                {enrollment ? (
                  // eslint-disable-next-line @next/next/no-img-element -- Supabase's QR code, an SVG data address
                  <img src={enrollment.qrCode} alt={t('qrAlt')} className="size-full" />
                ) : (
                  <Loader2 className="size-5 animate-spin text-muted-foreground" aria-hidden />
                )}
              </div>
              <div className="min-w-0 flex-1 space-y-3">
                <p className="text-sm">{t('scan')}</p>
                {enrollment && (
                  <div className="space-y-1.5">
                    <p className="text-xs text-muted-foreground">{t('cantScan')}</p>
                    <code
                      data-testid="two-factor-secret"
                      className="block w-fit max-w-full truncate rounded-md border bg-muted/50 px-2 py-1 font-mono text-xs tracking-wider select-all"
                    >
                      {enrollment.secret.replace(/(.{4})/g, '$1 ').trim()}
                    </code>
                  </div>
                )}
              </div>
            </div>
            <div className="space-y-2">
              <Label htmlFor="two-factor-setup-code">{t('codeLabel')}</Label>
              <Input
                id="two-factor-setup-code"
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={7}
                placeholder="123456"
                value={code}
                onChange={(e) => setCode(e.target.value)}
                className={CODE_FIELD}
              />
              {error && (
                <p role="alert" className="text-sm text-destructive">
                  {error}
                </p>
              )}
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={cancelSetup} disabled={busy}>
              {t('cancel')}
            </Button>
            <Button
              onClick={confirmSetup}
              disabled={busy || !enrollment || digits(code).length !== 6}
            >
              {busy && <Loader2 className="me-2 h-4 w-4 animate-spin" />}
              {t('verify')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* The recovery codes, shown once. */}
      <Dialog open={dialog === 'codes'} onOpenChange={(open) => !open && saved && setDialog(null)}>
        <DialogContent showCloseButton={false}>
          <DialogHeader>
            <DialogTitle>{t('codesTitle')}</DialogTitle>
            <DialogDescription>{t('codesDescription')}</DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <ul
              data-testid="two-factor-codes"
              className="grid grid-cols-2 gap-x-6 gap-y-1.5 rounded-lg border bg-muted/40 p-3 font-mono text-sm tracking-wider"
            >
              {codes.map((c) => (
                <li key={c}>{c}</li>
              ))}
            </ul>
            <div className="flex flex-wrap gap-2">
              <Button variant="outline" onClick={copyCodes}>
                <Copy aria-hidden />
                {t('copy')}
              </Button>
              <Button variant="outline" onClick={downloadCodes} data-own-file>
                <Download aria-hidden />
                {t('download')}
              </Button>
            </div>
            <label className="flex items-start gap-2 text-sm">
              <Checkbox
                checked={saved}
                onCheckedChange={(checked) => setSaved(checked === true)}
                className="mt-0.5"
              />
              {t('savedCheck')}
            </label>
          </div>
          <DialogFooter>
            <Button onClick={() => setDialog(null)} disabled={!saved}>
              {t('done')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Turn off: a code first. */}
      <Dialog open={dialog === 'off'} onOpenChange={(open) => !open && !busy && setDialog(null)}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>{t('offTitle')}</DialogTitle>
            <DialogDescription>{t('offDescription')}</DialogDescription>
          </DialogHeader>
          <div className="space-y-2">
            <Label htmlFor="two-factor-off-code">{t('offCodeLabel')}</Label>
            <Input
              id="two-factor-off-code"
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={7}
              placeholder="123456"
              value={code}
              onChange={(e) => setCode(e.target.value)}
              className={CODE_FIELD}
            />
            {error && (
              <p role="alert" className="text-sm text-destructive">
                {error}
              </p>
            )}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDialog(null)} disabled={busy}>
              {t('keep')}
            </Button>
            <Button
              variant="outline"
              className="text-destructive hover:text-destructive"
              onClick={confirmTurnOff}
              disabled={busy || digits(code).length !== 6}
            >
              {busy && <Loader2 className="me-2 h-4 w-4 animate-spin" />}
              {t('turnOff')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  );
}

function Row({
  icon,
  title,
  detail,
  action,
}: {
  icon: React.ReactNode;
  title: string;
  detail: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="flex items-center gap-3 p-3">
      <span className="flex size-8 shrink-0 items-center justify-center rounded-md border bg-muted/50 text-muted-foreground">
        {icon}
      </span>
      <div className="min-w-0 flex-1">
        <p className="font-medium">{title}</p>
        {detail && <p className="text-xs text-muted-foreground">{detail}</p>}
      </div>
      {action}
    </div>
  );
}
