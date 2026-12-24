'use client';

import { useState } from 'react';
import { useFormatter, useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { AlertTriangle, Check, Globe, Info, Plus, Trash2, UserRound } from 'lucide-react';
import { Link } from '@/i18n/navigation';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { CONTACT_SALES_URL } from '@/config/plans';
import { useCaughtErrorText } from '@/hooks/use-server-error';
import {
  addIpRule,
  disableIpAllowlist,
  enableIpAllowlist,
  removeIpRule,
  type IpAllowlistRefusal,
  type IpAllowlistSettings,
} from '@/lib/actions/ip-allowlist';
import { IP_LABEL_MAX } from '@/lib/ip-allowlist/constants';
import { cn } from '@/lib/utils';

const ON_BADGE =
  'border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-900/50 dark:bg-emerald-950/30 dark:text-emerald-400';
const AMBER =
  'flex items-start gap-2 rounded-lg border px-3 py-2 text-sm border-amber-200 bg-amber-50 text-amber-900 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-200';

/**
 * Settings › Team & access › Sign-in & security: the workspace's IP
 * allowlist (00684, #3491; the approved mockup, 2026-12-23). The list with
 * a label per entry, the address this browser comes from, and the switch
 * that turns the list on once that address is in it. Admins only.
 */
export function IpAllowlistCard({
  settings,
  onChanged,
}: {
  settings: IpAllowlistSettings;
  onChanged: () => void;
}) {
  const t = useTranslations('settings.ipAllowlist');
  const format = useFormatter();
  const errorText = useCaughtErrorText();
  const [cidr, setCidr] = useState('');
  const [label, setLabel] = useState('');
  const [inputError, setInputError] = useState<IpAllowlistRefusal | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [confirmOn, setConfirmOn] = useState(false);
  const [selfRefused, setSelfRefused] = useState<string | null>(null);

  const { enabled, rules, yourIp, yourRange, allowed } = settings;

  if (!allowed && !enabled) {
    return (
      <Card data-slot="ip-allowlist" data-state="locked">
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Globe className="h-4 w-4 text-muted-foreground" aria-hidden />
            {t('title')}
          </CardTitle>
          <p className="text-sm text-muted-foreground">{t('planOnly')}</p>
        </CardHeader>
        <CardContent>
          <a
            href={CONTACT_SALES_URL}
            target="_blank"
            rel="noreferrer"
            className="text-sm font-medium hover:underline"
          >
            {t('contactSales')}
          </a>
        </CardContent>
      </Card>
    );
  }

  async function run(
    key: string,
    action: () => Promise<{ ok: true } | { ok: false; reason: IpAllowlistRefusal }>,
  ) {
    setBusy(key);
    try {
      const result = await action();
      if (!result.ok) return result.reason;
      onChanged();
      return null;
    } catch (err) {
      toast.error(errorText(err, t('errors.failed')));
      return 'failed' as const;
    } finally {
      setBusy(null);
    }
  }

  async function add(value: string, name: string) {
    setInputError(null);
    const refused = await run('add', () => addIpRule({ cidr: value, label: name }));
    if (refused === null) {
      setCidr('');
      setLabel('');
      toast.success(t('added'));
    } else if (refused !== 'failed') {
      if (refused === 'plan' || refused === 'limit') toast.error(t(`errors.${refused}`));
      else setInputError(refused);
    }
  }

  async function remove(id: string, ruleCidr: string) {
    const refused = await run(`remove:${id}`, () => removeIpRule({ id }));
    if (refused === 'self') setSelfRefused(ruleCidr);
    else if (refused && refused !== 'failed') toast.error(t(`errors.${refused}`));
  }

  async function turnOn() {
    const refused = await run('enable', () => enableIpAllowlist());
    setConfirmOn(false);
    if (refused === null) toast.success(t('turnedOn'));
    else if (refused !== 'failed') toast.error(t(`errors.${refused}`));
  }

  async function turnOff() {
    const refused = await run('disable', () => disableIpAllowlist());
    if (refused === null) toast.success(t('turnedOff'));
  }

  // The switch turns on only once the address this browser comes from is listed.
  const canTurnOn = allowed && rules.length > 0 && yourIp !== null && yourRange !== null;
  const showNotListed = !enabled && rules.length > 0 && yourIp !== null && yourRange === null;
  const yourRule = rules.find((r) => r.cidr === yourRange) ?? null;

  return (
    <Card data-slot="ip-allowlist" data-state={enabled ? 'on' : 'off'}>
      <CardHeader>
        <div className="flex flex-wrap items-center gap-2">
          <CardTitle className="flex items-center gap-2">
            <Globe className="h-4 w-4 text-muted-foreground" aria-hidden />
            {t('title')}
          </CardTitle>
          {enabled && (
            <Badge variant="outline" data-status="on" className={ON_BADGE}>
              {t('on')}
            </Badge>
          )}
        </div>
        <p className="text-sm text-muted-foreground">{t('description')}</p>
      </CardHeader>
      <CardContent className="space-y-5">
        <div className="flex items-start justify-between gap-4">
          <div>
            <p className="text-sm font-medium">{t('enforce')}</p>
            <p className="mt-0.5 text-sm text-muted-foreground">
              {enabled
                ? t.rich('refusedLine', {
                    count: settings.refusedLast7Days,
                    link: (chunks) => (
                      <Link
                        href="/dashboard/settings/activity-log"
                        className="font-medium text-foreground hover:underline"
                      >
                        {chunks}
                      </Link>
                    ),
                  })
                : t('enforceHint')}
            </p>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={enabled}
            aria-label={t('enforce')}
            disabled={busy !== null || (!enabled && !canTurnOn)}
            onClick={() => (enabled ? void turnOff() : setConfirmOn(true))}
            className={cn(
              'relative mt-0.5 h-[18px] w-[30px] shrink-0 rounded-full transition-colors focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-50',
              enabled ? 'bg-foreground' : 'bg-muted-foreground/40',
            )}
          >
            <span
              aria-hidden
              className={cn(
                'absolute top-0.5 size-3.5 rounded-full bg-background transition-[inset-inline-start]',
                enabled ? 'start-[14px]' : 'start-0.5',
              )}
            />
          </button>
        </div>

        {showNotListed && (
          <div className={AMBER} role="status">
            <AlertTriangle
              className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-500"
              aria-hidden
            />
            <span>{t('notListed', { ip: yourIp })}</span>
          </div>
        )}
        {yourIp === null && (
          <div className={AMBER} role="status">
            <AlertTriangle
              className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-500"
              aria-hidden
            />
            <span>{t('unknownIp')}</span>
          </div>
        )}

        {yourIp !== null && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-muted/40 px-3 py-2">
            <p className="text-sm">
              <span className="text-muted-foreground">{t('yourIp')}</span>{' '}
              <span className="font-mono text-[13px] font-medium" data-slot="your-ip">
                {yourIp}
              </span>
            </p>
            {yourRange ? (
              <Badge variant="outline" className={ON_BADGE}>
                <Check aria-hidden />
                {t('inList')}
              </Badge>
            ) : (
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={busy !== null || !allowed}
                onClick={() => void add(yourIp, t('myIpLabel'))}
              >
                <Plus aria-hidden />
                {t('addMyIp')}
              </Button>
            )}
          </div>
        )}

        {rules.length > 0 ? (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b text-xs text-muted-foreground">
                  <th className="pe-3 pb-2 text-start font-medium">{t('columns.address')}</th>
                  <th className="pe-3 pb-2 text-start font-medium">{t('columns.label')}</th>
                  <th className="pe-3 pb-2 text-start font-medium">{t('columns.addedBy')}</th>
                  <th className="pb-2">
                    <span className="sr-only">{t('columns.actions')}</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {rules.map((rule) => (
                  <tr key={rule.id} className="border-b last:border-0" data-slot="ip-rule">
                    <td className="py-2.5 pe-3">
                      <span className="font-mono text-[13px]">{rule.cidr}</span>
                      {rule.id === yourRule?.id && (
                        <Badge variant="outline" className={cn(ON_BADGE, 'ms-2')}>
                          <UserRound aria-hidden />
                          {t('youAreHere')}
                        </Badge>
                      )}
                    </td>
                    <td className="py-2.5 pe-3">{rule.label || '—'}</td>
                    <td className="py-2.5 pe-3 text-xs text-muted-foreground">
                      {[
                        rule.createdByName,
                        format.dateTime(new Date(rule.createdAt), {
                          day: 'numeric',
                          month: 'short',
                        }),
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </td>
                    <td className="py-2.5 text-end">
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-sm"
                        aria-label={t('remove', { address: rule.cidr })}
                        disabled={busy !== null}
                        onClick={() => void remove(rule.id, rule.cidr)}
                        className="text-muted-foreground"
                      >
                        <Trash2 aria-hidden />
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="rounded-lg border border-dashed px-3 py-4 text-center text-sm text-muted-foreground">
            {t('empty')}
          </p>
        )}

        {allowed && (
          <form
            className="flex flex-col gap-2 sm:flex-row sm:items-start"
            onSubmit={(e) => {
              e.preventDefault();
              void add(cidr, label);
            }}
          >
            <div className="min-w-0 flex-1 space-y-1">
              <Input
                value={cidr}
                onChange={(e) => {
                  setCidr(e.target.value);
                  setInputError(null);
                }}
                placeholder={t('addressPlaceholder')}
                aria-label={t('columns.address')}
                aria-invalid={inputError !== null}
                className={cn('font-mono', inputError && 'border-destructive')}
                maxLength={64}
              />
              {inputError && (
                <p className="text-xs text-destructive">{t(`errors.${inputError}`)}</p>
              )}
            </div>
            <Input
              value={label}
              onChange={(e) => setLabel(e.target.value)}
              placeholder={t('labelPlaceholder')}
              aria-label={t('columns.label')}
              maxLength={IP_LABEL_MAX}
              className="min-w-0 flex-1"
            />
            <Button type="submit" variant="outline" disabled={busy !== null || !cidr.trim()}>
              <Plus aria-hidden />
              {t('add')}
            </Button>
          </form>
        )}

        <p className="flex items-start gap-1.5 text-xs text-muted-foreground">
          <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />
          <span>{t('note')}</span>
        </p>
      </CardContent>

      <Dialog open={confirmOn} onOpenChange={(open) => !open && setConfirmOn(false)}>
        <DialogContent className="sm:max-w-lg" data-slot="ip-allowlist-confirm">
          <DialogHeader>
            <DialogTitle>{t('confirm.title')}</DialogTitle>
            <DialogDescription>{t('confirm.description')}</DialogDescription>
          </DialogHeader>
          <div className="space-y-2 rounded-lg border bg-muted/40 p-3 text-sm">
            <p className="flex items-center gap-2">
              <Check className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" aria-hidden />
              {t('confirm.yourIp', {
                ip: yourIp ?? '',
                entry: yourRule?.label || yourRange || '',
              })}
            </p>
            <p className="text-xs text-muted-foreground">
              {t('confirm.count', { count: rules.length })}
            </p>
          </div>
          <DialogFooter>
            <DialogClose render={<Button variant="outline" disabled={busy !== null} />}>
              {t('confirm.cancel')}
            </DialogClose>
            <Button type="button" disabled={busy !== null} onClick={() => void turnOn()}>
              {t('confirm.submit')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={selfRefused !== null} onOpenChange={(open) => !open && setSelfRefused(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{t('selfRefused.title')}</DialogTitle>
            <DialogDescription>
              {t('selfRefused.description', { address: selfRefused ?? '' })}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <DialogClose render={<Button />}>{t('selfRefused.ok')}</DialogClose>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  );
}
