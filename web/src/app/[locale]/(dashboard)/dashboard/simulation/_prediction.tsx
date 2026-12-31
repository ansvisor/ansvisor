'use client';

import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { useFormatter, useTranslations } from 'next-intl';
import { ArrowLeft } from 'lucide-react';
import { CardImageScope } from '@/components/card-image';
import { InfoTip } from '@/components/settings/info-tip';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { platformLabel } from '@/config/platform-labels';
import { getSimulationPrediction, type PredictionRead } from '@/lib/actions/simulation';
import {
  OUTCOMES,
  triedIn,
  type PredictionDetail,
  type ResultBrand,
  type ResultNeed,
  type ResultRow,
} from '@/lib/simulation/results';
import { reasonText, topReasons } from '@/lib/simulation/words';
import { cn } from '@/lib/utils';
import { PathCard, type PathRead } from './_answer-path';
import { PeopleCard } from './_people';
import { OwnPageFacts } from './_own-page';
import { PromptPicker } from './_prompt-picker';
import {
  BAR_LABEL,
  BAR_ROW,
  ResultCard,
  ShareBars,
  TableOrList,
  Untested,
  usePercent,
  usePrice,
} from './_result-parts';

/** Reasons shown with their words: the rest are added up. */
const REASONS = 6;

/** One prediction in detail, read when it is opened. */
export function WithPrediction({
  brandId,
  id,
  children,
}: {
  brandId: string;
  id: string;
  children: (prediction: PredictionDetail) => ReactNode;
}) {
  const t = useTranslations('simulation');
  const [read, setRead] = useState<{ id: string; answer: PredictionRead } | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let current = true;
    getSimulationPrediction(brandId, id)
      .catch(() => ({ ok: false }) as const)
      .then((answer) => {
        if (current) setRead({ id, answer });
      });
    return () => {
      current = false;
    };
  }, [brandId, id, attempt]);

  if (read?.id !== id) return <Skeleton className="h-96 w-full rounded-xl" />;
  if (read.answer.ok) return children(read.answer.prediction);
  return (
    <div
      role="alert"
      className="space-y-3 rounded-xl bg-card p-5 text-sm ring-1 ring-foreground/10"
    >
      <p>{t('results.loadFailed')}</p>
      <Button
        variant="outline"
        onClick={() => {
          setRead(null);
          setAttempt((n) => n + 1);
        }}
      >
        {t('retry')}
      </Button>
    </div>
  );
}

/** One prompt on one platform: whom the agents ended up with, and why. */
export function PredictionView({
  brandId,
  row,
  rows,
  onOpen,
  onBack,
  onTry,
  path,
  onPath,
}: {
  brandId: string;
  row: ResultRow;
  rows: ResultRow[];
  path: PathRead;
  /** Goes on to the prompt's way into the answers. */
  onPath: () => void;
  onOpen: (id: string) => void;
  onBack: () => void;
  /** Goes on to what the answers could say. */
  onTry: () => void;
}) {
  const t = useTranslations('simulation.results');
  const tPage = useTranslations('simulation');
  const prompts = useMemo(() => triedIn(rows), [rows]);
  return (
    <div className="space-y-4">
      <Button variant="outline" size="sm" onClick={onBack}>
        <ArrowLeft className="rtl:rotate-180" aria-hidden />
        {tPage('steps.back')}
      </Button>
      <PromptPicker prompts={prompts} id={row.id} onPick={onOpen} />
      <Untested />
      <PathCard
        rows={rows.filter((r) => r.promptKey === row.promptKey)}
        read={path}
        onOpen={onPath}
      />
      <WithPrediction brandId={brandId} id={row.id}>
        {(prediction) => (
          <CardImageScope
            range={`${row.text} · ${platformLabel(row.platform)} · ${t('notForecast')}`}
          >
            <Detail detail={prediction} row={row} onTry={onTry} />
          </CardImageScope>
        )}
      </WithPrediction>
    </div>
  );
}

function Detail({
  detail,
  row,
  onTry,
}: {
  detail: PredictionDetail;
  row: ResultRow;
  onTry: () => void;
}) {
  const t = useTranslations('simulation.results');
  const tAll = useTranslations('simulation');
  const percent = usePercent();
  const { stage, why, needs, brands } = detail;
  const { top, rest } = topReasons(why?.reasons ?? [], REASONS, why?.missed ?? 0);
  const lines = [
    ...top.map((r) => ({
      id: `${r.key}:${r.needId ?? ''}`,
      text: reasonText(tAll, r, needs),
      count: r.count,
    })),
    ...(rest > 0 ? [{ id: 'rest', text: t('otherReasons'), count: rest }] : []),
  ];
  const most = Math.max(1, ...lines.map((l) => l.count));

  return (
    <>
      <ResultCard
        image="simulation-who"
        title={t(`${stage}.who`)}
        hint={stage === 'bofu' ? undefined : t('several')}
      >
        <div className="flex flex-wrap items-start gap-x-8 gap-y-4">
          <div>
            <p className="text-4xl font-semibold tabular-nums">{percent(detail.share)}</p>
            <p className="font-medium">{t(`${stage}.you`)}</p>
            {detail.low !== null && detail.high !== null && (
              <p className="flex items-center gap-1 text-muted-foreground">
                {t('range', { low: percent(detail.low), high: percent(detail.high) })}
                <InfoTip label={t('rangeHelpLabel')} text={t('rangeHelp')} />
              </p>
            )}
          </div>
          <div className="min-w-0 flex-[1_1_18rem]">
            <ShareBars bars={brands.map((b) => ({ ...b, label: b.name }))} />
          </div>
        </div>
      </ResultCard>
      {stage === 'bofu' && (
        <ResultCard image="simulation-outcomes" title={t('outcomesTitle')}>
          <ShareBars
            bars={OUTCOMES.map((id) => ({
              id,
              label: t(`outcomes.${id}`),
              share: detail.outcomes[id] ?? 0,
              own: id === 'own',
            }))}
          />
        </ResultCard>
      )}
      <ResultCard image="simulation-own-page" title={t('page.title')} hint={t('page.help')}>
        <OwnPageFacts row={row} />
      </ResultCard>
      {why && why.missed > 0 && (
        <ResultCard
          image="simulation-reasons"
          title={t(`${stage}.why`, { count: why.missed })}
          hint={t('whyHelp')}
        >
          <ul className="@container space-y-2.5">
            {lines.map((line) => (
              <li key={line.id} className={BAR_ROW}>
                <span className={BAR_LABEL}>{line.text}</span>
                <span aria-hidden className="h-2 overflow-hidden rounded-full bg-muted">
                  <span
                    className="block h-full rounded-full bg-muted-foreground/40"
                    style={{ width: `${(100 * line.count) / most}%` }}
                  />
                </span>
                <span className="text-end font-medium tabular-nums">{line.count}</span>
              </li>
            ))}
          </ul>
          <Button
            variant="outline"
            size="sm"
            className="mt-4"
            data-card-image="skip"
            onClick={onTry}
          >
            {tAll('whatIf.try')}
          </Button>
        </ResultCard>
      )}
      {detail.people && (
        <PeopleCard key={`people-${detail.id}`} detail={detail} people={detail.people} />
      )}
      <Facts detail={detail} note={row.otherMoney ? t('otherMoney') : null} />
    </>
  );
}

/** What the answers say of each brand, side by side. */
function Facts({ detail, note }: { detail: PredictionDetail; note: string | null }) {
  const t = useTranslations('simulation.results.facts');
  const format = useFormatter();
  const { brands, needs } = detail;
  const price = usePrice();
  const needCell = (need: ResultNeed, facts: NonNullable<ResultBrand['facts']>) => {
    if (need.kind === 'price' && facts.price !== null) return price(need, facts.price);
    if (need.kind === 'price' && facts.otherMoney)
      return <span className="text-muted-foreground">{t('otherMoney')}</span>;
    const met = facts.needs[need.id];
    if (met == null) return <span className="text-muted-foreground">{t('unsaid')}</span>;
    return met ? (
      <span className="text-green-700 dark:text-green-400">{t('met')}</span>
    ) : (
      <span className="text-red-700 dark:text-red-400">{t('unmet')}</span>
    );
  };
  const lines: { id: string; label: string; of: (b: ResultBrand) => ReactNode }[] = [
    {
      id: 'named',
      label: t('named'),
      of: (b) => t('namedIn', { count: b.facts?.answers ?? 0, total: detail.answers }),
    },
    { id: 'tell', label: t('how'), of: (b) => b.facts && t(`tell.${b.facts.tell}`) },
    {
      id: 'place',
      label: t('place'),
      of: (b) => b.facts && format.number(b.facts.place),
    },
    ...needs.map((need) => ({
      id: `need-${need.id}`,
      label: need.label,
      of: (b: ResultBrand) => b.facts && needCell(need, b.facts),
    })),
  ];
  const table = (
    <Table scrollHint>
      <TableHeader>
        <TableRow>
          <TableHead className="min-w-36">
            <span className="sr-only">{t('title')}</span>
          </TableHead>
          {brands.map((b) => (
            <TableHead key={b.id} className={cn('min-w-28', b.own && 'text-foreground')}>
              {b.name}
            </TableHead>
          ))}
        </TableRow>
      </TableHeader>
      <TableBody>
        {lines.map((line) => (
          <TableRow key={line.id}>
            <TableCell className="whitespace-normal text-muted-foreground">{line.label}</TableCell>
            {brands.map((b) => (
              <TableCell key={b.id} className={cn('whitespace-normal', b.own && 'font-medium')}>
                {line.of(b) ?? '–'}
              </TableCell>
            ))}
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
  // By line, not by brand: the brands stay next to each other.
  const list = (
    <dl className="divide-y">
      {lines.map((line) => (
        <div key={line.id} className="space-y-1 py-3 first:pt-0 last:pb-0">
          <dt className="font-medium break-words">{line.label}</dt>
          {brands.map((b) => (
            <dd key={b.id} className="flex items-baseline justify-between gap-4">
              <span
                className={cn(
                  'min-w-0 break-words',
                  b.own ? 'font-medium' : 'text-muted-foreground',
                )}
              >
                {b.name}
              </span>
              <span className={cn('shrink-0 text-end', b.own && 'font-medium')}>
                {line.of(b) ?? '–'}
              </span>
            </dd>
          ))}
        </div>
      ))}
    </dl>
  );
  return (
    <ResultCard image="simulation-answers" title={t('title')} hint={t('help')}>
      <TableOrList table={table} list={list} />
      {note && <p className="mt-3 text-[13px] text-muted-foreground">{note}</p>}
    </ResultCard>
  );
}
