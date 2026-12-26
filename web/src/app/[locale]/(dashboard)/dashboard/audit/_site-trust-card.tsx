'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useFormatter, useNow, useTranslations } from 'next-intl';
import { Check, Clock, ExternalLink, Minus, X } from 'lucide-react';
import { Link } from '@/i18n/navigation';
import { Button } from '@/components/ui/button';
import { CardImage } from '@/components/card-image';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { LoadingDots } from '@/components/ui/loading-dots';
import { Skeleton } from '@/components/ui/skeleton';
import { getSiteTrust } from '@/lib/actions/audits';
import { ANSVISOR_BOT_GUIDE } from '@/lib/audit/failure';
import {
  SITE_TRUST_AUTHORS_PATH,
  SITE_TRUST_CHECKS,
  SITE_TRUST_DEFAULT_PATHS,
  SITE_TRUST_RECHECK_MS,
  siteTrustApplies,
  siteTrustOutOf,
  type SiteTrust,
  type SiteTrustCheck,
} from '@/lib/content/site-trust';
import { cn } from '@/lib/utils';
import { useUpgradeGate } from '@/components/providers/upgrade-gate';

/**
 * Site trust (Content Editor Quality spec §8, CE-043): the brand's five
 * site-level checks, "Site trust {n}/5", each with the page that passes it
 * or what to add, at the address the site's language uses. A brand with no
 * authors isn't asked for author pages: that row says so, and the score is
 * out of 4. Quality's "Fix in Site Audit" lands here (#site-trust),
 * and the score is worth 5 Trust points on every page.
 */
export function SiteTrustCard({ brandId }: { brandId: string }) {
  const t = useTranslations('audit.siteTrust');
  const format = useFormatter();
  const [trust, setTrust] = useState<SiteTrust | null>(null);
  const [failed, setFailed] = useState(false);
  const [checking, setChecking] = useState(false);
  // A read-only workspace (plan not active): Check again reads the site
  // again, a cost; it opens the upgrade dialog instead, and a partial read
  // isn't read again on its own.
  const { guard, isLocked } = useUpgradeGate();
  const tActions = useTranslations('readOnly.actions');

  const load = useCallback(
    async (refresh: boolean) => {
      setChecking(refresh);
      try {
        setTrust(await getSiteTrust(brandId, refresh));
        setFailed(false);
      } catch (err) {
        console.error('Failed to read the site trust:', err);
        setFailed(true);
      } finally {
        setChecking(false);
      }
    },
    [brandId],
  );
  useEffect(() => {
    void load(false);
  }, [load]);

  // The API keeps a read for SITE_TRUST_RECHECK_MS when asked again, so Check
  // again would answer the same read: it waits, and says until when.
  const now = useNow({ updateInterval: 15_000 });
  const recheckAt = trust ? Date.parse(trust.checkedAt) + SITE_TRUST_RECHECK_MS : 0;
  const tooSoon = !!trust && now.getTime() < recheckAt;
  // A partial read (the site didn't answer all of it) is read again once
  // that wait is over, as its rows say; not while the workspace is read-only.
  const partial = trust?.complete === false;
  useEffect(() => {
    if (partial && !tooSoon && !isLocked) void load(false);
  }, [partial, tooSoon, isLocked, load]);

  // Quality's "Fix in Site Audit" lands here (#site-trust): once the card has
  // its read, and the cards above have theirs, it scrolls into view once.
  const scrolled = useRef(false);
  useEffect(() => {
    if (!trust || scrolled.current || window.location.hash !== '#site-trust') return;
    scrolled.current = true;
    requestAnimationFrame(() => document.getElementById('site-trust')?.scrollIntoView());
  }, [trust]);

  return (
    <Card id="site-trust" className="scroll-mt-24">
      <CardHeader className="flex flex-row items-start justify-between gap-3 space-y-0">
        <div className="min-w-0">
          <CardTitle className="text-base">
            {trust
              ? t('title', { score: trust.score, outOf: siteTrustOutOf(trust) })
              : t('titleLoading')}
          </CardTitle>
          <p className="mt-0.5 text-xs text-muted-foreground">{t('description')}</p>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          <Button
            variant="outline"
            size="sm"
            className="shrink-0"
            disabled={checking || !trust || tooSoon}
            aria-describedby={tooSoon ? 'site-trust-recheck' : undefined}
            onClick={guard(() => void load(true), { action: tActions('checkSiteTrust') })}
          >
            {checking && <LoadingDots className="me-1.5" />}
            {t('checkAgain')}
          </Button>
          {/* It says itself when it was checked. */}
          {trust && <CardImage card="site-trust" range="" />}
        </div>
      </CardHeader>
      <CardContent className="pt-0">
        {/* While it reads, its rows' place, so the lists below don't move when they come. */}
        {!trust && !failed && (
          <div role="status" aria-busy="true">
            <span className="sr-only">{t('loading')}</span>
            <ul aria-hidden className="divide-y rounded-xl border">
              {SITE_TRUST_CHECKS.map((check) => (
                <li key={check} className="flex items-start gap-2.5 px-3 py-2.5">
                  <Skeleton className="mt-0.5 h-4 w-4 shrink-0 rounded-full" />
                  <div className="min-w-0 flex-1">
                    <div className="flex h-5 items-center">
                      <Skeleton className="h-3.5 w-32" />
                    </div>
                    <div className="flex h-4 items-center">
                      <Skeleton className="h-3 w-48 max-w-full" />
                    </div>
                  </div>
                </li>
              ))}
            </ul>
            <div className="mt-2 flex h-4 items-center">
              <Skeleton className="h-3 w-40" />
            </div>
          </div>
        )}
        {failed && !trust && (
          <p className="text-sm text-destructive" role="alert">
            {t('loadFailed')}{' '}
            <button type="button" className="underline" onClick={() => void load(false)}>
              {t('retry')}
            </button>
          </p>
        )}
        {trust && (
          <>
            <ul className="divide-y rounded-xl border">
              {SITE_TRUST_CHECKS.map((check) => (
                <CheckRow key={check} check={check} trust={trust} />
              ))}
            </ul>
            {failed && (
              <p className="mt-2 text-xs text-destructive" role="alert">
                {t('refreshFailed')}
              </p>
            )}
            <p className="mt-2 text-xs text-muted-foreground">
              {t('checkedAt', {
                date: format.dateTime(new Date(trust.checkedAt), {
                  dateStyle: 'medium',
                  timeStyle: 'short',
                }),
              })}
              {tooSoon && (
                <span id="site-trust-recheck" data-card-image="skip">
                  {' · '}
                  {t('checkAgainAt', {
                    time: format.dateTime(new Date(recheckAt), { timeStyle: 'short' }),
                  })}
                </span>
              )}
            </p>
          </>
        )}
      </CardContent>
    </Card>
  );
}

function CheckRow({ check, trust }: { check: SiteTrustCheck; trust: SiteTrust }) {
  const t = useTranslations('audit.siteTrust');
  const format = useFormatter();
  const result = trust.checks[check];
  const ok = !!result?.ok;
  const url = check === 'authorPages' ? null : (trust.checks[check].url ?? null);
  const authors = check === 'authorPages' ? trust.checks.authorPages.authors : [];
  const withoutPage = authors.filter((a) => !a.url).map((a) => a.name);
  // No authors for the brand (none of its pages by one, no default): not
  // counted, neither passed nor failed. Never someone else's name.
  const notCounted = !siteTrustApplies(trust, check);
  // With a partial read, a check that fails may only not have been read: no
  // advice to add what the site may already have.
  const unread = !ok && !notCounted && trust.complete === false;
  // Not read because a bot wall turned AnsvisorBot away: the site's to fix.
  const walled = unread && result?.walled === true;
  // Where to add a missing page: the address the site's language uses
  // ("/hakkimizda"), or English on a read from before the API said.
  const path =
    check === 'organizationSchema'
      ? ''
      : (trust.checks[check].suggest ?? SITE_TRUST_DEFAULT_PATHS[check]);

  let detail: React.ReactNode;
  if (walled) {
    detail = t.rich('walled', {
      link: (chunks) => (
        <a
          href={`${ANSVISOR_BOT_GUIDE}#allow-ansvisorbot`}
          target="_blank"
          rel="noopener noreferrer"
          data-action="siteTrust.letAnsvisorIn"
          className="font-medium text-foreground underline-offset-2 hover:underline"
        >
          {chunks}
        </a>
      ),
    });
  } else if (unread) {
    detail = t('notAnswered');
  } else if (notCounted) {
    detail = t.rich('checks.authorPages.noAuthors', {
      link: (chunks) => (
        <Link
          href={SITE_TRUST_AUTHORS_PATH}
          className="font-medium text-foreground underline-offset-2 hover:underline"
        >
          {chunks}
        </Link>
      ),
    });
  } else if (check === 'authorPages') {
    detail = ok
      ? t('checks.authorPages.ok', { count: authors.length })
      : t('checks.authorPages.missing', { names: format.list(withoutPage), path });
  } else if (check === 'organizationSchema') {
    detail = ok ? t('checks.organizationSchema.ok') : t('checks.organizationSchema.missing');
  } else {
    detail = ok ? t(`checks.${check}.ok`) : t(`checks.${check}.missing`, { path });
  }

  return (
    <li className="flex items-start gap-2.5 px-3 py-2.5">
      <span
        aria-hidden
        className={cn(
          'mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full',
          ok
            ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300'
            : unread || notCounted
              ? 'bg-muted text-muted-foreground'
              : 'bg-amber-100 text-amber-700 dark:bg-amber-950 dark:text-amber-300',
        )}
      >
        {ok ? (
          <Check className="h-3 w-3" />
        ) : notCounted ? (
          <Minus className="h-3 w-3" />
        ) : unread ? (
          <Clock className="h-3 w-3" />
        ) : (
          <X className="h-3 w-3" />
        )}
      </span>
      <div className="min-w-0 flex-1">
        <p className="text-sm font-medium">
          {t(`checks.${check}.name`)}
          <span className="sr-only">
            {' · '}
            {ok
              ? t('passes')
              : notCounted
                ? t('notCountedLabel')
                : walled
                  ? t('walledLabel')
                  : unread
                    ? t('notAnsweredLabel')
                    : t('missingLabel')}
          </span>
        </p>
        <p className="text-xs text-muted-foreground [overflow-wrap:anywhere]">{detail}</p>
      </div>
      {url && ok && (
        <a
          href={url}
          target="_blank"
          rel="noopener noreferrer"
          aria-label={t('openLabel', { name: t(`checks.${check}.name`) })}
          data-card-image="skip"
          className="flex shrink-0 items-center gap-1 text-xs text-muted-foreground hover:text-foreground"
        >
          {t('open')}
          <ExternalLink className="h-3 w-3" />
        </a>
      )}
    </li>
  );
}
