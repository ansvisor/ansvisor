'use client';

import { useEffect, useId, useState } from 'react';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { ArrowUpRight, Check, Loader2 } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useUpgradeGate } from '@/components/providers/upgrade-gate';
import { isSubscriptionInactive } from '@/lib/api-failure';
import {
  NEW_INTEGRATION_ISSUE_URL,
  OTHER_REQUESTS_PER_DAY,
  REQUEST_NOTE_MAX,
  soonIssueUrl,
  type SoonIntegration,
} from '@/config/integrations-soon';
import {
  readIntegrationRequests,
  sendIntegrationRequest,
  setIntegrationRequest,
} from '@/lib/actions/integration-requests';
import { cleanRequestNote } from '@/lib/integration-requests';
import { cn } from '@/lib/utils';
import { IntegrationMark } from './integration-tile';
import { integrationLogo } from '@/config/integration-logos';

const CARD =
  'flex min-h-36 flex-col gap-2 rounded-xl border border-dashed bg-card/60 p-3.5 dark:bg-card/40';

/**
 * Coming soon (00571): the integrations in the works, each on a dashed card
 * with Soon and I want this, which records the person's request and reads
 * Requested; clicked again, it takes the request back. The last card,
 * "Don't see yours?", takes a short note. Requests are read and written as
 * the person (lib/actions/integration-requests.ts), on the brand on screen.
 *
 * A self-hosted install's requests would stay in its own database, where
 * the team building these never sees them: there each card links to its
 * GitHub issue to follow, and "Don't see yours?" to a new one.
 */
export function SoonIntegrations({
  items,
  cloud,
  brandId,
  showOther,
}: {
  items: readonly SoonIntegration[];
  cloud: boolean;
  brandId: string | null;
  /** The "Don't see yours?" card, under every filter that shows Soon in full. */
  showOther: boolean;
}) {
  const t = useTranslations('settings.integrationCards.soon');
  const tGroups = useTranslations('settings.integrationCards.categories');
  const { guard, openUpgrade } = useUpgradeGate();
  const tActions = useTranslations('readOnly.actions');
  // The person's requests: null until read (or on self-host, never read).
  const [requested, setRequested] = useState<Set<string> | null>(null);
  const [sentToday, setSentToday] = useState(0);
  const [busy, setBusy] = useState<string | null>(null);

  useEffect(() => {
    if (!cloud) return;
    let live = true;
    readIntegrationRequests()
      .then((read) => {
        if (!live) return;
        setRequested(new Set(read.ok ? read.keys : []));
        if (read.ok) setSentToday(read.sentToday);
      })
      .catch(() => live && setRequested(new Set()));
    return () => {
      live = false;
    };
  }, [cloud]);

  /** A refusal for the plan or the demo brand opens the plan dialog; anything else, a toast. */
  const refused = (err: unknown, fallback: string) => {
    if (isSubscriptionInactive(err)) openUpgrade(tActions('requestIntegrations'));
    else toast.error(fallback);
  };

  const toggle = async (key: string) => {
    if (busy) return;
    const wanted = !requested?.has(key);
    const before = requested;
    // Shown at once; put back if it doesn't save.
    setRequested((now) => {
      const next = new Set(now ?? []);
      if (wanted) next.add(key);
      else next.delete(key);
      return next;
    });
    setBusy(key);
    try {
      const result = await setIntegrationRequest(key, wanted, brandId);
      if (!result.ok) {
        setRequested(before);
        toast.error(t('requestFailed'));
      }
    } catch (err) {
      setRequested(before);
      refused(err, t('requestFailed'));
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
      {items.map((item) => {
        const on = requested?.has(item.key) ?? false;
        return (
          <div key={item.key} data-soon={item.key} className={CARD}>
            <span className="flex items-center gap-2.5">
              <IntegrationMark name={item.name} {...integrationLogo(item.key)} />
              <span className="flex min-w-0 flex-col">
                <span className="truncate text-sm font-medium">{item.name}</span>
                <span className="text-[11px] font-medium tracking-wide text-muted-foreground uppercase">
                  {tGroups(item.category)}
                </span>
              </span>
            </span>
            <span className="line-clamp-2 text-xs text-muted-foreground">
              {t(`items.${item.key}`)}
            </span>
            <span className="mt-auto flex items-center gap-2 pt-1">
              <Badge variant="secondary" className="bg-muted text-muted-foreground">
                {t('badge')}
              </Badge>
              {cloud ? (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  aria-pressed={on}
                  aria-label={
                    on
                      ? t('requestedLabel', { name: item.name })
                      : t('wantLabel', { name: item.name })
                  }
                  disabled={requested === null || busy === item.key}
                  onClick={guard(() => void toggle(item.key), {
                    action: tActions('requestIntegrations'),
                  })}
                  className={cn(
                    'ms-auto h-7 gap-1 px-2.5 text-xs',
                    on &&
                      'border-emerald-500/40 bg-emerald-500/10 text-emerald-700 hover:bg-emerald-500/15 dark:text-emerald-400',
                  )}
                >
                  {busy === item.key ? (
                    <Loader2 className="h-3 w-3 animate-spin" aria-hidden />
                  ) : (
                    on && <Check className="h-3 w-3" aria-hidden />
                  )}
                  {on ? t('requested') : t('want')}
                </Button>
              ) : (
                item.issue !== null && (
                  <a
                    href={soonIssueUrl(item.issue)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="ms-auto inline-flex items-center gap-0.5 rounded-sm text-xs font-medium underline-offset-4 hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                  >
                    {t('followOnGitHub')}
                    <ArrowUpRight className="h-3.5 w-3.5 rtl:-scale-x-100" aria-hidden />
                  </a>
                )
              )}
            </span>
          </div>
        );
      })}
      {showOther && (
        <OtherRequestCard
          cloud={cloud}
          brandId={brandId}
          sentToday={sentToday}
          onSent={() => setSentToday((n) => n + 1)}
          refused={refused}
        />
      )}
    </div>
  );
}

/** "Don't see yours?": a short note, sent as a request; then "Thanks, we got it." */
function OtherRequestCard({
  cloud,
  brandId,
  sentToday,
  onSent,
  refused,
}: {
  cloud: boolean;
  brandId: string | null;
  sentToday: number;
  onSent: () => void;
  refused: (err: unknown, fallback: string) => void;
}) {
  const t = useTranslations('settings.integrationCards.soon.other');
  const tActions = useTranslations('readOnly.actions');
  const { guard } = useUpgradeGate();
  const inputId = useId();
  const [note, setNote] = useState('');
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const atLimit = sentToday >= OTHER_REQUESTS_PER_DAY;

  const send = async () => {
    const checked = cleanRequestNote(note);
    if (!checked.ok) {
      setProblem(t(checked.problem));
      return;
    }
    setProblem(null);
    setSending(true);
    try {
      const result = await sendIntegrationRequest(checked.note, brandId);
      if (result.ok) {
        setSent(true);
        setNote('');
        onSent();
      } else {
        setProblem(
          result.error === 'short' || result.error === 'long' || result.error === 'tooMany'
            ? t(result.error)
            : t('failed'),
        );
      }
    } catch (err) {
      refused(err, t('failed'));
    } finally {
      setSending(false);
    }
  };

  return (
    <div data-soon="other" className={CARD}>
      <span className="text-sm font-medium">{t('title')}</span>
      {!cloud ? (
        <>
          <span className="text-xs text-muted-foreground">{t('selfHosted')}</span>
          <a
            href={NEW_INTEGRATION_ISSUE_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="mt-auto inline-flex items-center gap-0.5 self-start rounded-sm text-xs font-medium underline-offset-4 hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
          >
            {t('askOnGitHub')}
            <ArrowUpRight className="h-3.5 w-3.5 rtl:-scale-x-100" aria-hidden />
          </a>
        </>
      ) : sent ? (
        <p
          role="status"
          className="flex items-center gap-1.5 text-xs text-emerald-700 dark:text-emerald-400"
        >
          <Check className="h-3.5 w-3.5 shrink-0" aria-hidden />
          {t('sent')}
        </p>
      ) : atLimit ? (
        <p className="text-xs text-muted-foreground">{t('tooMany')}</p>
      ) : (
        <form
          className="mt-auto flex flex-col gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            guard(() => void send(), { action: tActions('requestIntegrations') })();
          }}
        >
          <label htmlFor={inputId} className="text-xs text-muted-foreground">
            {t('label')}
          </label>
          <Input
            id={inputId}
            value={note}
            maxLength={REQUEST_NOTE_MAX}
            placeholder={t('placeholder')}
            aria-invalid={problem ? true : undefined}
            aria-describedby={problem ? `${inputId}-problem` : undefined}
            onChange={(e) => {
              setNote(e.target.value);
              if (problem) setProblem(null);
            }}
            className="h-8 text-sm"
          />
          {problem && (
            <p id={`${inputId}-problem`} className="text-xs text-destructive">
              {problem}
            </p>
          )}
          <Button
            type="submit"
            size="sm"
            className="h-7 self-start text-xs"
            disabled={sending || !note.trim()}
          >
            {sending && <Loader2 className="h-3 w-3 animate-spin" aria-hidden />}
            {t('send')}
          </Button>
        </form>
      )}
    </div>
  );
}
