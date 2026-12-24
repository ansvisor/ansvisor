'use client';

import { useMemo, useState } from 'react';
import { useTranslations } from 'next-intl';
import { Diff, History } from 'lucide-react';
import type { PromptResult } from '@/types';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { InfoTip } from '@/components/settings/info-tip';
import { cn } from '@/lib/utils';
import { formatDateTime, formatMonthDay } from '@/lib/format';
import { stripEntityMarkup } from '@/lib/entity-markup';
import {
  brandChanges,
  diffAnswerText,
  foldUnchanged,
  sourceChanges,
  wordCounts,
  type BrandChange,
  type DiffSegment,
} from '@/lib/answer-diff';

const SENTIMENT_RANK = { negative: 0, neutral: 1, positive: 2 } as const;

const UP = 'text-green-600 dark:text-green-400';
const DOWN = 'text-red-600 dark:text-red-400';
const ADDED =
  'rounded-sm bg-emerald-500/15 px-0.5 text-emerald-800 no-underline dark:bg-emerald-500/20 dark:text-emerald-300';
const REMOVED =
  'rounded-sm bg-red-500/10 px-0.5 text-red-700 line-through dark:bg-red-500/15 dark:text-red-300';

/**
 * "What changed" on an AI answer's page (#3462): the brands that entered or
 * left, the sources added or removed, the sentiment and score moves, and on
 * Compare the word changes against the previous answer. Built from the two
 * stored answers only.
 */
export function AnswerChanges({
  result,
  previous,
  brandName,
}: {
  result: PromptResult;
  previous: PromptResult;
  brandName: string;
}) {
  const t = useTranslations('answerChanges');
  const tInsights = useTranslations('insights');
  const [showText, setShowText] = useState(false);
  const [showSame, setShowSame] = useState(false);

  const brands = useMemo(
    () => brandChanges(previous, result, brandName),
    [previous, result, brandName],
  );
  const sources = useMemo(
    () => sourceChanges(previous.citations, result.citations),
    [previous, result],
  );
  const blocks = useMemo(
    () => diffAnswerText(stripEntityMarkup(previous.response), stripEntityMarkup(result.response)),
    [previous, result],
  );
  const counts = wordCounts(blocks);

  const sentimentMove = SENTIMENT_RANK[result.sentiment] - SENTIMENT_RANK[previous.sentiment];
  const scoreBefore = Math.round(previous.visibilityScore);
  const scoreAfter = Math.round(result.visibilityScore);

  return (
    <Card>
      <CardContent className="p-6">
        <div className="mb-1 flex flex-wrap items-center gap-2">
          <h2 className="flex items-center gap-1.5 text-sm font-medium">
            <History className="h-3.5 w-3.5 text-muted-foreground" />
            {t('title')}
            <InfoTip label={t('infoLabel')} text={[t('hintCompared'), t('hintBrands')]} />
          </h2>
          <span className="flex-1" />
          <Button
            variant={showText ? 'default' : 'outline'}
            size="sm"
            className="gap-1.5"
            aria-pressed={showText}
            onClick={() => setShowText((v) => !v)}
          >
            <Diff className="h-3.5 w-3.5" />
            {t('compare')}
          </Button>
        </div>
        <p className="mb-4 text-xs text-muted-foreground">
          {t('dates', {
            before: formatDateTime(previous.createdAt),
            after: formatDateTime(result.createdAt),
          })}
        </p>

        <div className="grid gap-3 md:grid-cols-3">
          <Column title={t('brands')}>
            {brands.length === 0 ? (
              <p className="text-[13px] text-muted-foreground">{t('noBrands')}</p>
            ) : (
              brands.map((b) => <BrandLine key={`${b.own}-${b.name}`} change={b} />)
            )}
          </Column>

          <Column title={t('sources')}>
            {sources.added.length + sources.removed.length + sources.unchanged.length === 0 ? (
              <p className="text-[13px] text-muted-foreground">{t('noSources')}</p>
            ) : (
              <>
                {sources.added.map((s) => (
                  <Line key={`a-${s.key}`} mark="added" title={s.url}>
                    {s.key}
                  </Line>
                ))}
                {sources.removed.map((s) => (
                  <Line key={`r-${s.key}`} mark="removed" title={s.url}>
                    {s.key}
                  </Line>
                ))}
                {showSame &&
                  sources.unchanged.map((s) => (
                    <Line key={`u-${s.key}`} mark="equal" title={s.url}>
                      {s.key}
                    </Line>
                  ))}
                {sources.unchanged.length > 0 && (
                  <button
                    type="button"
                    className="pt-1 text-xs text-muted-foreground hover:text-foreground hover:underline"
                    onClick={() => setShowSame((v) => !v)}
                  >
                    {showSame ? t('hide') : t('unchanged', { count: sources.unchanged.length })}
                  </button>
                )}
              </>
            )}
          </Column>

          <Column title={t('answer')}>
            <Line label={t('sentiment')}>
              {sentimentMove === 0 ? (
                tInsights(result.sentiment)
              ) : (
                <>
                  {tInsights(previous.sentiment)} →{' '}
                  <span className={sentimentMove > 0 ? UP : DOWN}>
                    {tInsights(result.sentiment)}
                  </span>
                </>
              )}
            </Line>
            <Line label={t('visibility')}>
              {scoreBefore === scoreAfter ? (
                scoreAfter
              ) : (
                <>
                  {scoreBefore} →{' '}
                  <span className={scoreAfter > scoreBefore ? UP : DOWN}>{scoreAfter}</span>
                </>
              )}
            </Line>
            <Line label={t('text')}>
              {counts.added + counts.removed === 0 ? (
                t('sameText')
              ) : (
                <>
                  <span className={UP}>+{counts.added}</span> /{' '}
                  <span className={DOWN}>−{counts.removed}</span> {t('words')}
                </>
              )}
            </Line>
          </Column>
        </div>

        {showText && (
          <div className="mt-4 border-t pt-4" data-slot="answer-text-diff">
            <div className="mb-3 flex flex-wrap items-center gap-3 text-xs text-muted-foreground">
              <ins className={ADDED}>{t('added')}</ins>
              <del className={REMOVED}>{t('removed')}</del>
              <span className="flex-1" />
              <span>
                {formatMonthDay(previous.createdAt)} → {formatMonthDay(result.createdAt)}
              </span>
            </div>
            {counts.added + counts.removed === 0 ? (
              <p className="text-sm text-muted-foreground">{t('sameTextLong')}</p>
            ) : (
              <TextDiff blocks={blocks} />
            )}
          </div>
        )}
      </CardContent>
    </Card>
  );
}

/** The note shown instead of the card for the first answer to a prompt. */
export function NoPreviousAnswer({ platform, location }: { platform: string; location?: string }) {
  const t = useTranslations('answerChanges');
  return (
    <Card>
      <CardContent className="flex items-center gap-2.5 px-4 py-3.5 text-[13px] text-muted-foreground">
        <History className="h-3.5 w-3.5 shrink-0" />
        {location ? t('firstIn', { platform, location }) : t('first', { platform })}
      </CardContent>
    </Card>
  );
}

function TextDiff({ blocks }: { blocks: ReturnType<typeof diffAnswerText> }) {
  const t = useTranslations('answerChanges');
  const [opened, setOpened] = useState<Set<number>>(new Set());
  const items = useMemo(() => foldUnchanged(blocks), [blocks]);
  return (
    <div className="space-y-3 text-sm leading-relaxed">
      {items.map((item, i) => {
        if (item.kind === 'equal') return <p key={i}>{item.text}</p>;
        if (item.kind === 'changed') return <p key={i}>{item.segments.map(segment)}</p>;
        if (opened.has(i)) return item.blocks.map((text, k) => <p key={`${i}-${k}`}>{text}</p>);
        return (
          <div
            key={i}
            className="flex items-center gap-2 text-xs text-muted-foreground before:flex-1 before:border-t before:border-dashed after:flex-1 after:border-t after:border-dashed"
          >
            <button
              type="button"
              className="hover:text-foreground hover:underline"
              onClick={() => setOpened((s) => new Set(s).add(i))}
            >
              {t('folded', { count: item.blocks.length })}
            </button>
          </div>
        );
      })}
    </div>
  );
}

function segment(s: DiffSegment, k: number) {
  if (s.type === 'added') {
    return (
      <ins key={k} className={ADDED}>
        {s.text}
      </ins>
    );
  }
  if (s.type === 'removed') {
    return (
      <del key={k} className={REMOVED}>
        {s.text}
      </del>
    );
  }
  return <span key={k}>{s.text}</span>;
}

function Column({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="min-w-0 rounded-lg border px-3.5 py-3">
      <h3 className="mb-2 text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
        {title}
      </h3>
      {children}
    </div>
  );
}

const MARK = {
  added: {
    sign: '+',
    className: 'bg-emerald-500/15 text-emerald-800 dark:bg-emerald-500/20 dark:text-emerald-300',
  },
  removed: {
    sign: '−',
    className: 'bg-red-500/10 text-red-700 dark:bg-red-500/15 dark:text-red-300',
  },
  equal: { sign: '=', className: 'bg-muted text-muted-foreground' },
} as const;

/** One row: an optional +/−/= mark, a name, and a value on the right. */
function Line({
  mark,
  label,
  title,
  children,
}: {
  mark?: keyof typeof MARK;
  label?: React.ReactNode;
  title?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex min-w-0 items-center gap-2 py-0.5 text-[13px]">
      {mark && (
        <span
          aria-hidden
          className={cn(
            'grid h-[18px] w-[18px] shrink-0 place-items-center rounded-[5px] text-[13px] font-semibold',
            MARK[mark].className,
          )}
        >
          {MARK[mark].sign}
        </span>
      )}
      {label !== undefined ? (
        <>
          <span className="min-w-0 truncate">{label}</span>
          <span className="ms-auto whitespace-nowrap text-xs tabular-nums text-muted-foreground">
            {children}
          </span>
        </>
      ) : (
        <span
          className={cn(
            'min-w-0 truncate',
            mark === 'removed' && 'text-muted-foreground line-through',
          )}
          title={title}
        >
          {children}
        </span>
      )}
    </div>
  );
}

function BrandLine({ change }: { change: BrandChange }) {
  const t = useTranslations('answerChanges');
  const name = (
    <span className={cn(change.own && 'font-medium', change.change === 'left' && 'line-through')}>
      {change.name}
    </span>
  );
  const pos = (n: number | null) => (n == null ? '–' : t('position', { position: n }));
  let value: React.ReactNode;
  if (change.change === 'entered') {
    value = change.after == null ? t('entered') : t('enteredAt', { position: change.after });
  } else if (change.change === 'left') {
    value = t('left');
  } else if (change.before === change.after || change.before == null || change.after == null) {
    value = pos(change.after);
  } else {
    value = (
      <>
        {pos(change.before)} →{' '}
        <span className={change.after < change.before ? UP : DOWN}>{pos(change.after)}</span>
      </>
    );
  }
  const mark =
    change.change === 'entered' ? 'added' : change.change === 'left' ? 'removed' : 'equal';
  return (
    <div className="flex min-w-0 items-center gap-2 py-0.5 text-[13px]">
      <span
        aria-hidden
        className={cn(
          'grid h-[18px] w-[18px] shrink-0 place-items-center rounded-[5px] text-[13px] font-semibold',
          MARK[mark].className,
        )}
      >
        {MARK[mark].sign}
      </span>
      <span className={cn('min-w-0 truncate', change.change === 'left' && 'text-muted-foreground')}>
        {name}
      </span>
      <span className="ms-auto whitespace-nowrap text-xs tabular-nums text-muted-foreground">
        {value}
      </span>
    </div>
  );
}
