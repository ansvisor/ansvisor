'use client';

import { useEffect, useId, useState, type FormEvent } from 'react';
import { useFormatter, useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { Loader2, Search } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { useUpgradeGate } from '@/components/providers/upgrade-gate';
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import { useUserRole } from '@/hooks/use-user-role';
import {
  readBingWebmaster,
  saveBingWebmasterKey,
  turnOffBingWebmaster,
  type BingWebmasterError,
  type BingWebmasterState,
} from '@/lib/bing-webmaster-client';
import { useBrandStore } from '@/stores/use-brand-store';
import { useReportIntegration } from './integration-status';

const BING_WEBMASTER_URL = 'https://www.bing.com/webmasters';

/** The site's host, from https://<host>/. */
const hostOfSite = (siteUrl: string | null) =>
  siteUrl?.replace(/^https:\/\//, '').replace(/\/$/, '') ?? '';

/**
 * Bing Webmaster Tools (#2381, 00694) for the active brand: with the
 * brand's own API key saved, each page that goes live through Send to CMS
 * is submitted to Bing Webmaster Tools once, beside IndexNow. Admins and
 * managers paste the key (Bing checks it on the brand's site first), replace
 * it, or turn it off; the key is never shown again. Members see whether it
 * is on.
 */
export function BingWebmasterCard() {
  const t = useTranslations('settings.bingWebmaster');
  const tCards = useTranslations('settings.integrationCards');
  const tActions = useTranslations('readOnly.actions');
  const format = useFormatter();
  const id = useId();
  const { activeBrandId, brands } = useBrandStore();
  const { canManage } = useUserRole();
  const { guard, openUpgrade } = useUpgradeGate();
  const brand = brands.find((b) => b.id === activeBrandId) ?? null;

  // As read for a brand: another brand's never shows.
  const [read, setRead] = useState<{
    brandId: string;
    state: BingWebmasterState | null;
    failed: boolean;
  } | null>(null);
  const [busy, setBusy] = useState<'save' | 'off' | null>(null);
  const [apiKey, setApiKey] = useState('');
  const [replacing, setReplacing] = useState(false);
  const [error, setError] = useState<BingWebmasterError | null>(null);

  useEffect(() => {
    if (!activeBrandId) return;
    let cancelled = false;
    readBingWebmaster(activeBrandId).then((result) => {
      if (cancelled) return;
      setRead(
        result.ok
          ? { brandId: activeBrandId, state: result.bing, failed: false }
          : { brandId: activeBrandId, state: null, failed: true },
      );
    });
    return () => {
      cancelled = true;
    };
  }, [activeBrandId]);

  const current = read?.brandId === activeBrandId ? read : null;
  const state = current?.state ?? null;
  const setState = (next: BingWebmasterState) =>
    setRead((r) => (r && r.brandId === activeBrandId ? { ...r, state: next } : r));

  const on = !!state?.siteUrl;
  const refused = on && !!state?.keyRefusedAt;
  const host = on ? hostOfSite(state!.siteUrl) : (state?.domainHost ?? '');
  const date = (iso: string) => format.dateTime(new Date(iso), { dateStyle: 'medium' });

  const save = async () => {
    if (!activeBrandId || !apiKey.trim()) return;
    setBusy('save');
    setError(null);
    const result = await saveBingWebmasterKey(activeBrandId, apiKey.trim());
    setBusy(null);
    if (!result.ok) {
      if (result.code === 'subscription') return openUpgrade();
      return setError(result.code);
    }
    setApiKey('');
    setReplacing(false);
    setState(result.bing);
    toast.success(t('saved'));
  };

  const turnOff = async () => {
    if (!activeBrandId) return;
    setBusy('off');
    const result = await turnOffBingWebmaster(activeBrandId);
    setBusy(null);
    if (!result.ok) {
      if (result.code === 'subscription') return openUpgrade();
      return void toast.error(t(`errors.${result.code}`));
    }
    if (state) setState({ ...state, siteUrl: null, setAt: null, keyRefusedAt: null, quota: null });
    toast.success(t('turnedOff'));
  };

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    guard(() => void save(), { action: tActions('setUpBingWebmaster') })();
  };

  // Its state for its card on Settings › Integrations, as this card reads it.
  useReportIntegration(
    'bing-webmaster-tools',
    !activeBrandId
      ? { state: 'no_brand' }
      : !current
        ? { state: 'checking' }
        : current.failed || !state
          ? { state: 'unavailable' }
          : refused
            ? { state: 'attention' }
            : on
              ? { state: 'connected', label: t('on'), meta: host }
              : !state.configured
                ? { state: 'not_configured' }
                : state.domainHost
                  ? { state: 'off', label: tCards('status.notSetUp') }
                  : { state: 'off', label: tCards('status.noDomain') },
  );

  const keyForm = (
    <form onSubmit={onSubmit} className="space-y-2">
      <div className="flex flex-wrap gap-2">
        <Input
          id={`${id}-key`}
          aria-label={t('keyLabel')}
          aria-describedby={error ? `${id}-error` : undefined}
          aria-invalid={error ? true : undefined}
          type="password"
          // Not a sign-in to Ansvisor: no saved password is offered here.
          autoComplete="new-password"
          spellCheck={false}
          value={apiKey}
          onChange={(e) => {
            setApiKey(e.target.value);
            setError(null);
          }}
          placeholder={t('keyLabel')}
          className="h-8 min-w-40 flex-1"
        />
        <Button type="submit" size="sm" disabled={busy !== null || !apiKey.trim()}>
          {busy === 'save' && <Loader2 className="me-2 h-3.5 w-3.5 animate-spin" />}
          {busy === 'save' ? t('saving') : t('save')}
        </Button>
      </div>
      {error && (
        <p id={`${id}-error`} role="alert" className="text-sm text-red-600 dark:text-red-400">
          {t(`errors.${error}`)}
        </p>
      )}
    </form>
  );

  return (
    <div className="space-y-4 rounded-lg border bg-card p-4">
      <div className="flex items-start gap-3">
        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-md border bg-muted/50">
          <Search className="h-5 w-5 text-muted-foreground" />
        </div>
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <p className="text-sm font-medium">{t('title')}</p>
            {on && !refused && (
              <Badge
                variant="outline"
                className="border-emerald-500/30 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400"
              >
                {t('on')}
              </Badge>
            )}
          </div>
          <p className="text-sm text-muted-foreground">
            {brand ? t('description', { brand: brand.name }) : t('noBrand')}
          </p>
        </div>
      </div>

      {!activeBrandId ? null : !current ? (
        <Skeleton className="h-16 w-full" />
      ) : current.failed || !state ? (
        <p className="text-sm text-muted-foreground">{t('unavailable')}</p>
      ) : !canManage ? (
        <p className="text-sm text-muted-foreground">
          {on ? t('memberOn', { host }) : t('memberOff')}
        </p>
      ) : !on ? (
        !state.configured ? (
          <p className="text-sm text-muted-foreground">{t('notConfigured')}</p>
        ) : !state.domainHost ? (
          <p className="text-sm text-muted-foreground">{t('noDomain')}</p>
        ) : (
          <div className="space-y-3">
            <ol className="list-decimal space-y-2 ps-5 text-sm">
              <li className="[overflow-wrap:anywhere]">
                {t.rich('stepVerify', {
                  host,
                  link: (chunks) => (
                    <a
                      href={BING_WEBMASTER_URL}
                      target="_blank"
                      rel="noreferrer noopener"
                      className="underline underline-offset-2"
                    >
                      {chunks}
                    </a>
                  ),
                })}
              </li>
              <li>{t('stepKey')}</li>
              <li>
                {t('stepPaste')}
                <div className="mt-1.5">{keyForm}</div>
              </li>
            </ol>
            <p className="text-xs text-muted-foreground">{t('keyNote')}</p>
          </div>
        )
      ) : (
        <div className="space-y-3">
          <dl
            data-slot="bing-webmaster-details"
            className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1 text-sm"
          >
            <dt className="text-muted-foreground">{t('site')}</dt>
            <dd className="[overflow-wrap:anywhere]">{state.siteUrl}</dd>
            <dt className="text-muted-foreground">{t('apiKey')}</dt>
            <dd>{state.setAt ? t('keySaved', { date: date(state.setAt) }) : '—'}</dd>
            <dt className="text-muted-foreground">{t('today')}</dt>
            <dd>
              {state.quota?.daily != null
                ? t('quotaLeft', { count: state.quota.daily })
                : t('quotaUnknown')}
            </dd>
          </dl>
          {refused ? (
            <p
              data-slot="bing-webmaster-refused"
              className="rounded-md border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-sm text-amber-700 dark:text-amber-400"
            >
              {t('keyRefused', { date: date(state.keyRefusedAt!) })}
            </p>
          ) : (
            <p className="text-sm text-muted-foreground [overflow-wrap:anywhere]">
              {t('onNote', { host })}
            </p>
          )}
          {(replacing || refused) && keyForm}
          <div className="flex flex-wrap items-center gap-2">
            {!replacing && !refused && (
              <Button
                variant="outline"
                size="sm"
                disabled={busy !== null}
                onClick={() => setReplacing(true)}
              >
                {t('replaceKey')}
              </Button>
            )}
            <Dialog>
              <DialogTrigger
                render={<Button variant="outline" size="sm" disabled={busy !== null} />}
              >
                {busy === 'off' && <Loader2 className="me-2 h-3.5 w-3.5 animate-spin" />}
                {t('turnOff')}
              </DialogTrigger>
              <DialogContent className="sm:max-w-sm">
                <DialogHeader>
                  <DialogTitle>{t('turnOffTitle')}</DialogTitle>
                  <DialogDescription>{t('turnOffDescription')}</DialogDescription>
                </DialogHeader>
                <DialogFooter>
                  <DialogClose render={<Button variant="outline" />}>{t('cancel')}</DialogClose>
                  <DialogClose
                    render={
                      <Button
                        variant="destructive"
                        onClick={guard(() => void turnOff(), {
                          action: tActions('setUpBingWebmaster'),
                        })}
                      />
                    }
                  >
                    {t('turnOff')}
                  </DialogClose>
                </DialogFooter>
              </DialogContent>
            </Dialog>
          </div>
        </div>
      )}
    </div>
  );
}
