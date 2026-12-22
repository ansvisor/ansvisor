'use client';

import { useState, type ReactNode } from 'react';
import { useTranslations } from 'next-intl';
import { Calendar, ExternalLink, X } from 'lucide-react';
import { Button, buttonVariants } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { GoalCard } from '@/components/ui/goal-card';
import { PageDot } from '@/components/layout/page-dot';
import { BLOCKED_AUDIT_GUIDE } from '@/components/audit/audit-failed-card';
import type { AuditAutoStatus, AutoAuditRun } from '@/lib/actions/audits';
import { nextAutoRun, type NextAutoRun } from '@/lib/audit-auto-runs';
import { formatMonthDay } from '@/lib/format';
import type { PageDotFact } from '@/lib/page-dots';

/** The critical checks a red dot names, by their key; another key is named as an issue. */
const CRITICAL_NAMES = ['ai-bot-access', 'json-ld-validity', 'canonical'] as const;

const DAY_MS = 24 * 60 * 60 * 1000;

/** Whole calendar days from `now` to `iso`, in the viewer's time zone. */
export function daysUntil(iso: string, now: Date): number {
  const day = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  return Math.round((day(new Date(iso)) - day(now)) / DAY_MS);
}

const dismissKey = (brandId: string) => `audit-auto-run-dismissed:${brandId}`;

function readDismissed(brandId: string): string | null {
  try {
    return window.localStorage.getItem(dismissKey(brandId));
  } catch {
    return null;
  }
}

/**
 * The one-line status strip under Run audit on the Overview (the redesign's
 * mockup): "Last auto-audit Nov 27 · 6 pages · 53 critical issues · next run
 * Dec 4 (25 pages)", with View issues, which opens the Issues tab. It is the
 * in-app notice after an auto-audit run (SA-006) and the summary line's next
 * run in one: the run's pages, the audits that failed, a way to the pages
 * (View pages), dismissed per run in this browser. Without a run to show,
 * or once it is dismissed, it says when the next auto-audit runs, or that
 * auto-audit is off.
 *
 * Its dot (lib/page-dots.ts autoAuditDots) says what is new, in words too:
 * grey while the run audits; green, "Score 72 → 78 · 3 issues fixed", once
 * a run finished since the last visit; red when it found a critical check
 * newly failing, or couldn't reach the site; yellow while auto-audit is off,
 * with Set up.
 *
 * It sits on the dark goal card (the owner's call, 5 Dec 2026), like Your
 * next goal elsewhere, so the run's news reads first; red stays red there.
 */
export function AutoRunNotice({
  brandId,
  run,
  auto,
  now,
  loading = false,
  onViewPages,
  onViewIssues,
  dot = null,
  onSetUp,
}: {
  brandId: string;
  run: AutoAuditRun | null;
  /** Auto-audit this billing period; absent until read, or from an older API. */
  auto?: AuditAutoStatus | null;
  /** For the next run's day. */
  now: Date;
  /** The page's first read is under way: a placeholder of the strip's height. */
  loading?: boolean;
  /** Shows the Pages list, where the run's audits are, latest first. */
  onViewPages?: () => void;
  /** Shows the Issues tab; absent while it has nothing to show. */
  onViewIssues?: () => void;
  dot?: PageDotFact | null;
  /** Opens the auto-audit settings: yellow's Set up. */
  onSetUp?: () => void;
}) {
  const t = useTranslations('audit.autoRun');
  const tStrip = useTranslations('audit.strip');
  const tCritical = useTranslations('pageDots.critical');
  const tReasons = useTranslations('pageDots.reasons');
  const [dismissed, setDismissed] = useState(() => readDismissed(brandId));

  // While the page's first read runs, a strip of the same height holds its
  // place, so what is under it doesn't move when it fills in.
  if (loading) {
    return (
      <GoalCard
        aria-hidden
        data-testid="audit-status-strip-skeleton"
        className="flex items-center gap-3.5 px-4 py-2.5 sm:px-4 sm:py-2.5"
      >
        <div className="flex h-5 items-center">
          <Skeleton className="h-3.5 w-28" />
        </div>
        <Skeleton className="h-3.5 w-24" />
        <Skeleton className="h-3.5 w-36" />
      </GoalCard>
    );
  }

  // A red dot names the checks: "AI crawlers blocked, structured data broken".
  const named: PageDotFact | null =
    dot?.reason === 'newCritical'
      ? {
          ...dot,
          values: {
            ...dot.values,
            issues: String(dot.values?.issues ?? '')
              .split(',')
              .filter(Boolean)
              .map((key) =>
                (CRITICAL_NAMES as readonly string[]).includes(key)
                  ? tCritical(key as (typeof CRITICAL_NAMES)[number])
                  : key,
              )
              .join(', '),
          },
        }
      : dot;
  const shown = run && dismissed !== run.id ? run : null;
  // Audits neither completed nor running: they failed, e.g. on a page that blocks bots.
  const failed = shown ? Math.max(0, shown.pages - shown.completed - shown.running) : 0;
  // A finished run that read no page at all: never "0 pages · 0 critical issues".
  const noneAudited = !!shown && shown.status !== 'running' && shown.completed === 0 && failed > 0;
  const words =
    named && named.colour !== 'grey' && !(noneAudited && named.reason === 'auditUnreachable')
      ? tReasons(named.reason, named.values ?? {})
      : null;
  const setUp = named?.colour === 'yellow' && onSetUp;

  // This month's next run, else next month's first; within a day when its
  // turn has started without it (the next daily sweep takes it).
  const next: NextAutoRun | null = auto?.enabled ? nextAutoRun(auto, now) : null;
  const b = (chunks: ReactNode) => <b className="font-semibold text-foreground">{chunks}</b>;

  const parts: ReactNode[] = [];
  if (shown) {
    parts.push(t.rich('last', { b, date: formatMonthDay(shown.startedAt) }));
    if (shown.status === 'running') {
      parts.push(t('running', { pages: shown.pages, completed: shown.completed }));
    } else if (noneAudited) {
      parts.push(
        <b className="font-semibold text-red-600 dark:text-red-400">
          {t('noneAudited', { count: failed })}
        </b>,
      );
    } else {
      parts.push(t('pages', { count: shown.completed }));
      parts.push(
        shown.criticalIssues > 0 ? (
          <b className="font-semibold text-red-600 dark:text-red-400">
            {t('critical', { count: shown.criticalIssues })}
          </b>
        ) : (
          t('critical', { count: 0 })
        ),
      );
    }
    if (failed > 0 && !noneAudited) parts.push(t('failed', { count: failed }));
    if (next && auto) {
      parts.push(
        next.soon
          ? t('nextRunSoon')
          : t('nextRunPages', { date: formatMonthDay(next.at), count: auto.perRun }),
      );
    }
  } else if (next && auto) {
    const days = daysUntil(next.at, now);
    const when = next.soon
      ? tStrip('withinADay')
      : days <= 0
        ? tStrip('today')
        : days === 1
          ? tStrip('tomorrow')
          : tStrip('onDate', { date: formatMonthDay(next.at) });
    parts.push(tStrip.rich('nextAuto', { b, when, count: auto.perRun }));
  } else if (words) {
    // Off or paused, or a red dot with no run to show: the dot's words say it.
    parts.push(<span className="font-medium text-foreground">{t('label')}</span>);
  } else if (auto && !auto.enabled) {
    parts.push(tStrip('autoOff'));
  }

  if (parts.length === 0 && !onViewIssues) return null;

  const dismiss = () => {
    if (!shown) return;
    try {
      window.localStorage.setItem(dismissKey(brandId), shown.id);
    } catch {
      // Private mode: it stays dismissed until the page is opened again.
    }
    setDismissed(shown.id);
  };

  return (
    <GoalCard
      role="status"
      data-testid="audit-status-strip"
      className="flex flex-wrap items-center gap-x-3.5 gap-y-1.5 py-1.5 pe-1.5 ps-4 text-[13px] sm:py-1.5 sm:pe-1.5 sm:ps-4"
    >
      <Calendar className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
      {/* Wraps rather than cut off the next run on a narrow screen. */}
      <p className="min-w-0 flex-1 py-1 text-muted-foreground">
        {parts.map((part, i) => (
          <span key={i}>
            {i > 0 && ' · '}
            {part}
            {i === 0 && named && <PageDot dot={named} className="ms-1.5 align-middle" />}
          </span>
        ))}
        {words && <span aria-hidden>{` · ${words}`}</span>}
      </p>
      <div className="ms-auto flex shrink-0 items-center gap-1">
        {setUp && (
          <Button variant="ghost" size="sm" className="h-7 text-xs" onClick={onSetUp}>
            {t('setUp')}
          </Button>
        )}
        {noneAudited && (
          <a
            href={BLOCKED_AUDIT_GUIDE}
            target="_blank"
            rel="noopener noreferrer"
            data-action="audit.letAnsvisorIn"
            className={buttonVariants({ variant: 'ghost', size: 'sm', className: 'h-7 text-xs' })}
          >
            {t('letIn')}
            <ExternalLink className="ms-1 h-3 w-3" aria-hidden />
          </a>
        )}
        {shown && onViewPages && (
          <Button variant="ghost" size="sm" className="h-7 text-xs" onClick={onViewPages}>
            {t('viewPages')}
          </Button>
        )}
        {onViewIssues && (
          <Button
            variant="ghost"
            size="sm"
            className="h-7 font-medium text-foreground"
            data-action="audit.viewIssues"
            onClick={onViewIssues}
          >
            {t('viewIssues')}
          </Button>
        )}
        {shown && (
          <Button variant="ghost" size="icon-sm" onClick={dismiss} aria-label={t('dismiss')}>
            <X className="h-4 w-4" />
          </Button>
        )}
      </div>
    </GoalCard>
  );
}
