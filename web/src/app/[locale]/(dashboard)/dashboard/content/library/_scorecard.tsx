'use client';

import { useEffect, useState } from 'react';
import { useTranslations } from 'next-intl';
import { CardImage, CardImageScope } from '@/components/card-image';
import { InfoTip } from '@/components/settings/info-tip';
import { Button } from '@/components/ui/button';
import { GOLD_BUTTON } from '@/components/ui/selected';
import { Sheet, SheetContent, SheetDescription, SheetTitle } from '@/components/ui/sheet';
import { Skeleton } from '@/components/ui/skeleton';
import { pagePath } from '@/lib/content/overlap';
import type { SiteType } from '@/lib/content/page-types';
import {
  STAGES,
  addDays,
  cardVerdict,
  clicksGap,
  figuresAt,
  isCompared,
  isNewPage,
  latestStage,
  movement,
  offersImprove,
  outcomesAt,
  readyOn,
  rowAt,
  type DraftScorecard,
  type Money,
  type Outcome,
  type ScorecardRow,
  type Stage,
  type Verdict,
} from '@/lib/content/scorecard';
import { readScorecard } from '@/lib/content/scorecard-client';
import { formatNumber, getFormatLocale } from '@/lib/format';
import { formatMoneyIn } from '@/lib/traffic-ai-value';
import { visitChange } from '@/lib/traffic-change';
import { formatPctChange } from '@/lib/traffic-kpis';
import { cn } from '@/lib/utils';

/** A UTC day as the interface writes it; one of another year keeps its year. */
export function dayLabel(day: string): string {
  const thisYear = day.slice(0, 4) === new Date().toISOString().slice(0, 4);
  return new Date(`${day}T00:00:00Z`).toLocaleDateString(getFormatLocale(), {
    year: thisYear ? undefined : 'numeric',
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
  });
}

const TONE: Partial<Record<Verdict, string>> = {
  gained: 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-400',
  lost: 'bg-red-500/10 text-red-700 dark:text-red-400',
};

/** What a page's result says, as a chip. */
export function VerdictChip({ verdict }: { verdict: Verdict }) {
  const t = useTranslations('contentEditor.library.result.states');
  return (
    <span
      data-slot="verdict"
      data-verdict={verdict}
      className={cn(
        'inline-flex shrink-0 items-center rounded-full px-2 py-0.5 text-xs font-medium whitespace-nowrap',
        TONE[verdict] ?? 'bg-muted text-muted-foreground',
      )}
    >
      {t(verdict)}
    </span>
  );
}

/**
 * A row's Result: its chip and, under it, the citations behind it at the
 * latest stage, or the day the first result comes. It opens the scorecard.
 */
export function ResultCell({
  row,
  title,
  onOpen,
}: {
  row: ScorecardRow & { verdict: Verdict };
  title: string;
  onOpen: () => void;
}) {
  const t = useTranslations('contentEditor.library.result');
  const { verdict, stage, citations, publishedOn } = row;
  const line =
    verdict === 'early' && publishedOn
      ? t('first', { date: dayLabel(readyOn(publishedOn, 30)) })
      : !stage || verdict === 'untracked'
        ? null
        : `${
            isCompared(verdict) && !isNewPage(row)
              ? t('fromTo', {
                  prev: formatNumber(citations.prev),
                  cur: formatNumber(citations.cur),
                })
              : t('count', { count: citations.cur })
          } · ${t('day', { day: stage })}`;
  return (
    <button
      type="button"
      data-action="library.result"
      aria-label={t('open', { title })}
      onClick={onOpen}
      className="-mx-1.5 flex flex-col items-start gap-0.5 rounded-md px-1.5 py-1 text-start hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
    >
      <VerdictChip verdict={verdict} />
      {line && (
        <span className="text-xs whitespace-nowrap text-muted-foreground tabular-nums">{line}</span>
      )}
    </button>
  );
}

/** A read of one page's card: null card when it isn't published any more. */
interface CardRead {
  draftId: string;
  attempt: number;
  card: DraftScorecard | null;
  failed: boolean;
}

/**
 * A published page's scorecard (#4263): its AI citations, prompts, AI visits
 * and Google clicks, and what it brought in where that is measured, in the 30
 * days ending on day 30, 60 and 90 after it went live against the 30 before.
 * The latest stage ready opens first; one still to come says when.
 */
export function ScorecardSheet({
  draftId,
  title,
  site,
  currency,
  onClose,
  onImprove,
}: {
  draftId: string;
  title: string;
  site: SiteType;
  /** The currency Google Analytics' revenue is in; null while it isn't known. */
  currency: string | null;
  onClose: () => void;
  onImprove: (url: string) => void;
}) {
  const t = useTranslations('contentEditor.library.result');
  const [read, setRead] = useState<CardRead | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [picked, setPicked] = useState<Stage | null>(null);

  useEffect(() => {
    let cancelled = false;
    readScorecard(draftId)
      .then((card) => {
        if (!cancelled) setRead({ draftId, attempt, card, failed: false });
      })
      .catch((err) => {
        console.error('Failed to read the scorecard:', err);
        if (!cancelled) setRead({ draftId, attempt, card: null, failed: true });
      });
    return () => {
      cancelled = true;
    };
  }, [draftId, attempt]);

  const current = read?.draftId === draftId && read.attempt === attempt ? read : null;
  const card = current?.card ?? null;
  const latest = card ? latestStage(card) : null;
  const verdict = card ? cardVerdict(card, latest) : null;
  const stage = picked ?? latest;

  return (
    <Sheet open onOpenChange={(open) => !open && onClose()}>
      <SheetContent className="gap-0 overflow-y-auto p-5 data-[side=right]:w-full data-[side=right]:sm:max-w-lg">
        <SheetDescription className="pe-8 text-xs">{t('card.title')}</SheetDescription>
        <SheetTitle className="mt-1 pe-8 text-lg leading-snug [overflow-wrap:anywhere]">
          {title}
        </SheetTitle>
        {!current ? (
          <div className="mt-3 space-y-4" aria-busy="true">
            <Skeleton className="h-5 w-52" />
            <Skeleton className="h-14 w-full" />
            <Skeleton className="h-44 w-full" />
          </div>
        ) : !card || !verdict ? (
          <p className="mt-4 text-sm text-muted-foreground">
            {t('loadError')}{' '}
            <button
              type="button"
              className="font-medium text-foreground underline"
              onClick={() => setAttempt((n) => n + 1)}
            >
              {t('retry')}
            </button>
          </p>
        ) : (
          <>
            <div className="mt-2 flex flex-wrap items-center gap-2">
              {card.publishedOn && (
                <span className="text-sm text-muted-foreground">
                  {t('card.published', { date: dayLabel(card.publishedOn) })}
                </span>
              )}
              <VerdictChip verdict={verdict} />
            </div>
            {card.publishedOn && card.onDomain && (
              <div
                role="group"
                aria-label={t('card.stages')}
                className="mt-4 grid grid-cols-3 gap-2"
              >
                {STAGES.map((s) => {
                  const over = card.windows.some((w) => w.stage === s);
                  return (
                    <button
                      key={s}
                      type="button"
                      disabled={!over}
                      aria-pressed={over && stage === s}
                      onClick={() => setPicked(s)}
                      className={cn(
                        'min-w-0 rounded-lg border px-3 py-2 text-start transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none',
                        over ? 'hover:bg-muted' : 'border-dashed text-muted-foreground',
                        over && stage === s && 'border-foreground bg-muted',
                      )}
                    >
                      <span className="block text-sm font-medium">{t('day', { day: s })}</span>
                      <span className="block text-xs text-muted-foreground">
                        {over
                          ? dayLabel(addDays(card.publishedOn!, s))
                          : t('card.ready', { date: dayLabel(readyOn(card.publishedOn!, s)) })}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
            {stage ? (
              <StageBody card={card} stage={stage} site={site} currency={currency} />
            ) : verdict === 'early' ? (
              <div className="mt-4 rounded-lg border px-4 py-6 text-center">
                <h3 className="text-sm font-medium">
                  {t('card.earlyTitle', { date: dayLabel(readyOn(card.publishedOn!, 30)) })}
                </h3>
                <p className="mt-1 text-sm text-muted-foreground">{t('card.earlyBody')}</p>
              </div>
            ) : (
              <Why verdict={verdict} />
            )}
            {card.url && offersImprove(verdict, latest) && (
              <div className="mt-4 flex flex-wrap items-center gap-3 rounded-lg border px-4 py-3">
                <div className="min-w-48 flex-1 text-sm">
                  <p className="font-medium">
                    {t(`improve.${verdict as 'flat' | 'lost' | 'low'}`, { day: latest! })}
                  </p>
                  <p className="text-muted-foreground">{t('improve.body')}</p>
                </div>
                <Button
                  variant="outline"
                  size="sm"
                  className={GOLD_BUTTON}
                  data-action="library.improve"
                  onClick={() => onImprove(card.url!)}
                >
                  {t('improve.button')}
                </Button>
              </div>
            )}
          </>
        )}
      </SheetContent>
    </Sheet>
  );
}

/** Why there is no verdict; nothing for one that speaks for itself. */
function Why({ verdict }: { verdict: Verdict }) {
  const t = useTranslations('contentEditor.library.result.why');
  if (
    verdict === 'gained' ||
    verdict === 'flat' ||
    verdict === 'lost' ||
    verdict === 'early' ||
    verdict === 'low'
  ) {
    return null;
  }
  return (
    <p data-slot="why" className="mt-4 rounded-lg bg-muted px-4 py-3 text-sm">
      {t(verdict)}
    </p>
  );
}

function StageBody({
  card,
  stage,
  site,
  currency,
}: {
  card: DraftScorecard;
  stage: Stage;
  site: SiteType;
  currency: string | null;
}) {
  const t = useTranslations('contentEditor.library.result');
  const tImpact = useTranslations('contentEditor.editor.impact');
  const row = rowAt(card, stage);
  if (!row) return null;
  const verdict = cardVerdict(card, stage);
  const isNew = isNewPage(row);
  const outcomes = outcomesAt(card, stage, site);
  const gap = clicksGap(card, stage);
  const labels = {
    citations: tImpact('metrics.citations'),
    prompts: tImpact('metrics.promptsCited'),
    aiVisits: tImpact('metrics.aiVisits'),
    gscClicks: tImpact('metrics.gscClicks'),
  };
  return (
    <CardImageScope range={card.url ? pagePath(card.url) : ''}>
      <div data-card="" className="mt-4">
        <div className="mb-2 flex items-center gap-1.5" data-card-image="skip">
          <h3 className="text-sm font-medium">{t('day', { day: stage })}</h3>
          <InfoTip label={t('column')} text={t('info')} />
          <CardImage
            card="content-scorecard"
            title={`${t('card.title')} · ${t('day', { day: stage })}`}
            className="ms-auto"
          />
        </div>
        <dl className="grid grid-cols-2 gap-2">
          {figuresAt(card, stage).map(({ key, cur, prev }) => (
            <Tile key={key} label={labels[key]}>
              <dd className="text-xl font-semibold tabular-nums">
                {cur === null ? '–' : formatNumber(cur)}
              </dd>
              <dd className="text-xs text-muted-foreground tabular-nums">
                {cur === null ? (
                  t('card.notMeasured')
                ) : prev === null ? (
                  t(isNew ? 'card.nothingBefore' : 'card.notCompared')
                ) : (
                  <Before cur={cur} prev={prev} />
                )}
              </dd>
            </Tile>
          ))}
        </dl>
        {outcomes.length > 0 && (
          <section data-slot="outcomes" className="mt-3">
            <h4 className="mb-2 text-xs font-medium text-muted-foreground">
              {tImpact('results.title')}
            </h4>
            <dl className="grid grid-cols-2 gap-2">
              {outcomes.map((outcome) => (
                <OutcomeTile
                  key={outcome.key}
                  outcome={outcome}
                  currency={currency}
                  isNew={isNew}
                />
              ))}
            </dl>
          </section>
        )}
        <Why verdict={verdict} />
        <p className="mt-3 text-xs text-muted-foreground">
          {t(isNew ? 'card.noteNew' : 'card.note', { day: stage })}
          {gap && !(isNew && gap === 'before') && ` ${t(`clicks.${gap}`)}`}
        </p>
      </div>
    </CardImageScope>
  );
}

function Tile({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="min-w-0 rounded-lg border px-3 py-2">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      {children}
    </div>
  );
}

/** What it was before, coloured only for a change big enough to mean something. */
function Before({ cur, prev }: { cur: number; prev: number }) {
  const t = useTranslations('contentEditor.library.result.card');
  const moved = movement(cur, prev);
  const change = visitChange(cur, prev);
  return (
    <span
      className={cn(
        moved === 'gained' && 'text-emerald-700 dark:text-emerald-400',
        moved === 'lost' && 'text-red-700 dark:text-red-400',
      )}
    >
      {t('before', { count: formatNumber(prev) })}
      {change.kind === 'pct' && ` · ${formatPctChange(change.pct)}`}
    </span>
  );
}

function OutcomeTile({
  outcome,
  currency,
  isNew,
}: {
  outcome: Outcome;
  currency: string | null;
  isNew: boolean;
}) {
  const t = useTranslations('contentEditor.library.result.card');
  const tImpact = useTranslations('contentEditor.editor.impact');
  const money = (amounts: Money) =>
    amounts.length === 0
      ? formatNumber(0)
      : amounts.map((m) => formatMoneyIn(m.value, m.currency ?? currency)).join(' + ');
  const label =
    outcome.key === 'keyEvents'
      ? tImpact('results.keyEvents')
      : tImpact(`conversions.cards.${outcome.key}`);
  const [cur, prev] =
    outcome.key === 'revenue'
      ? [money(outcome.cur), outcome.prev && money(outcome.prev)]
      : [formatNumber(outcome.cur), outcome.prev !== null && formatNumber(outcome.prev)];
  return (
    <Tile label={label}>
      <dd className="text-xl font-semibold tabular-nums [overflow-wrap:anywhere]">{cur}</dd>
      <dd className="text-xs text-muted-foreground tabular-nums">
        {prev ? t('before', { count: prev }) : t(isNew ? 'nothingBefore' : 'notCompared')}
      </dd>
    </Tile>
  );
}
