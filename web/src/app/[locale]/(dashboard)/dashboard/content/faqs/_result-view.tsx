'use client';

import { useEffect, useState } from 'react';
import { useFormatter, useTranslations } from 'next-intl';
import { ArrowLeft, Download, Pin, RefreshCw } from 'lucide-react';
import { InfoTip } from '@/components/settings/info-tip';
import { Button } from '@/components/ui/button';
import { CardImage, CardImageScope } from '@/components/card-image';
import { Card } from '@/components/ui/card';
import { LoadingDots } from '@/components/ui/loading-dots';
import { Skeleton } from '@/components/ui/skeleton';
import { useUpgradeGate } from '@/components/providers/upgrade-gate';
import {
  FAQ_CHOSEN,
  FAQ_METRICS,
  FAQ_SPARES,
  downloadFaqs,
  listFaqSets,
  pinFaqQuestion,
  readFaqResults,
  suggestFaqs,
  type FaqMetric,
  type FaqResults,
  type FaqSet,
} from '@/lib/content/faqs-client';
import { noteExport } from '@/lib/activity-log/note-transfer';
import { cn } from '@/lib/utils';
import {
  ContentUse,
  NumberDot,
  PageBanner,
  StatePill,
  saveHtml,
  useFaqsFailure,
  type FaqAllowance,
} from './_parts';
import { stepOf, type StepProps } from './_steps';

/** Every set a page can have beside its published one. */
const ALL = [
  'queued',
  'measuring',
  'review',
  'approved',
  'ready',
  'sending',
  'sent',
  'published',
] as const;

/**
 * A published page: what it earned in the 30 days after its FAQ went live
 * against the 30 before, and its FAQ written again, keeping the questions a
 * person pins. The published one stays until the new one is published.
 */
export function ResultView({
  brandId,
  canManage,
  go,
  onChange,
  setId,
  allowance,
}: StepProps & { setId: string; allowance: FaqAllowance }) {
  const t = useTranslations('content.faqs');
  const tActions = useTranslations('readOnly.actions');
  const format = useFormatter();
  const fail = useFaqsFailure();
  const { guard } = useUpgradeGate();
  const [sets, setSets] = useState<FaqSet[] | null>(null);
  const [data, setData] = useState<FaqResults | null>(null);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let live = true;
    void listFaqSets(brandId, ALL).then((r) => {
      if (!live) return;
      if (r.ok) setSets(r.value.sets);
      else setFailed(true);
    });
    void readFaqResults(brandId, setId).then((r) => {
      if (!live) return;
      if (r.ok) setData(r.value);
      else setFailed(true);
    });
    return () => {
      live = false;
    };
  }, [brandId, setId]);

  const back = (
    <Button variant="ghost" onClick={() => go('pages')}>
      <ArrowLeft aria-hidden className="rtl:rotate-180" />
      {t('result.allPages')}
    </Button>
  );
  const set = sets?.find((s) => s.id === setId && s.status === 'published');
  if (!set) {
    return (
      <div className="space-y-3">
        {back}
        {sets === null && !failed ? (
          <Skeleton className="h-96 w-full" />
        ) : (
          <p className="py-10 text-center text-sm text-muted-foreground">
            {t(failed ? 'errors.failed' : 'errors.not_found')}
          </p>
        )}
      </div>
    );
  }
  const next = sets?.find((s) => s.page.id === set.page.id && s.id !== set.id);

  const again = guard(
    async () => {
      setBusy(true);
      const result = await suggestFaqs(brandId, [{ url: set.page.url, type: set.page.type }]);
      setBusy(false);
      if (!result.ok) return fail(result);
      onChange();
      go('questions');
    },
    { action: tActions('faqs') },
  );
  const pin = (id: string, pinned: boolean) =>
    guard(
      async () => {
        const mark = (value: boolean) =>
          setSets(
            (all) =>
              all?.map((s) => ({
                ...s,
                items: s.items.map((i) => (i.id === id ? { ...i, pinned: value } : i)),
              })) ?? all,
          );
        mark(pinned);
        const result = await pinFaqQuestion(id, pinned);
        if (result.ok) return;
        mark(!pinned);
        fail(result);
      },
      { action: tActions('faqs') },
    );

  const change = (metric: FaqMetric) => {
    if (metric.prev === null) return { text: t('result.noBefore'), tone: 0 };
    const diff = metric.cur - metric.prev;
    if (diff === 0) return { text: t('result.same'), tone: 0 };
    const count = format.number(Math.abs(diff));
    return { text: t(diff > 0 ? 'result.more' : 'result.fewer', { count }), tone: diff };
  };

  return (
    <div className="space-y-3">
      {back}
      <Card className="gap-0 overflow-hidden py-0">
        <PageBanner
          page={set.page}
          label={
            <span className="flex flex-wrap items-center gap-2">
              {set.publishedAt &&
                t('result.since', {
                  date: format.dateTime(new Date(set.publishedAt), {
                    month: 'long',
                    day: 'numeric',
                  }),
                })}
              <StatePill status="published" />
            </span>
          }
        >
          <Button
            variant="outline"
            onClick={async () => {
              const result = await downloadFaqs(brandId, [set.id]);
              if (!result.ok) return fail(result);
              saveHtml(result.value);
              noteExport(brandId, 'content', 'html');
            }}
          >
            <Download aria-hidden />
            {t('download')}
          </Button>
          {canManage &&
            (next ? (
              <Button onClick={() => go(stepOf(next.status), next.id)}>
                {t('result.openNew')}
              </Button>
            ) : (
              <Button disabled={busy} onClick={again}>
                {busy ? <LoadingDots /> : <RefreshCw aria-hidden />}
                {t('result.again')}
              </Button>
            ))}
        </PageBanner>
        <CardImageScope range={set.page.url.replace(/^https?:\/\//, '')}>
          <section data-card="" className="border-b" data-guide="faq-results">
            <div
              className="flex items-start justify-between gap-2 px-4 pt-3"
              data-card-image="skip"
            >
              <h3 className="text-sm font-semibold">
                {t('result.title')}{' '}
                {data && (
                  <span className="font-normal text-muted-foreground">
                    {t('result.window', { days: data.days })}
                  </span>
                )}{' '}
                <InfoTip label={t('result.title')} text={t('result.note')} />
              </h3>
              {data?.results && (
                <CardImage
                  card="faq-results"
                  title={`${t('result.title')} ${t('result.window', { days: data.days })}`}
                  className="-mt-1"
                />
              )}
            </div>
            {!data ? (
              <Skeleton className="m-4 h-14" />
            ) : !data.results ? (
              <p className="px-4 pt-1 pb-4 text-sm text-muted-foreground">
                {t('result.waiting', {
                  days: data.days,
                  date: format.dateTime(new Date(`${data.readyOn}T12:00:00`), {
                    month: 'long',
                    day: 'numeric',
                  }),
                })}
              </p>
            ) : (
              <dl className="grid grid-cols-2 @xl:grid-cols-4 @xl:divide-x">
                {FAQ_METRICS.map((key) => {
                  const metric = data.results![key];
                  const moved = metric && change(metric);
                  return (
                    <div key={key} className="min-w-0 px-4 py-3">
                      <dt className="text-xs text-muted-foreground">{t(`metrics.${key}`)}</dt>
                      <dd>
                        <span className="mt-0.5 block text-xl font-bold tabular-nums">
                          {metric ? format.number(metric.cur) : '–'}
                        </span>
                        <span
                          className={cn(
                            'block text-xs tabular-nums',
                            !moved || moved.tone === 0
                              ? 'text-muted-foreground'
                              : moved.tone > 0
                                ? 'text-emerald-700 dark:text-emerald-400'
                                : 'text-red-600 dark:text-red-400',
                          )}
                        >
                          {moved ? moved.text : t('result.notMeasured')}
                        </span>
                      </dd>
                    </div>
                  );
                })}
              </dl>
            )}
          </section>
        </CardImageScope>
        {canManage && !next && (
          <div className="flex items-start gap-3 border-b px-4 py-3">
            <RefreshCw aria-hidden className="mt-0.5 size-4 shrink-0 text-gold-foreground" />
            <div className="min-w-0 flex-1 text-sm">
              <p className="font-medium">{t('result.askAgain')}</p>
              <p className="text-muted-foreground">
                {t('result.askAgainHint', { chosen: FAQ_CHOSEN, spares: FAQ_SPARES })}
              </p>
              <p className="mt-1 text-xs">
                <ContentUse allowance={allowance} pages={1} />
              </p>
            </div>
          </div>
        )}
        <ul className="divide-y">
          {set.items
            .filter((i) => i.kind === 'chosen' && i.answerState === 'ready')
            .map((item, i) => (
              <li key={item.id} className="flex items-center gap-3 px-4 py-2.5">
                <NumberDot n={i + 1} />
                <p className="min-w-0 flex-1 text-sm font-semibold">{item.question}</p>
                {canManage && !next && (
                  <button
                    type="button"
                    aria-pressed={item.pinned}
                    aria-label={t('result.keepNamed', { question: item.question })}
                    onClick={pin(item.id, !item.pinned)}
                    className={cn(
                      'inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-md px-1.5 py-1 text-xs outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring',
                      item.pinned
                        ? 'font-medium text-gold-foreground dark:text-gold'
                        : 'text-muted-foreground',
                    )}
                  >
                    <Pin aria-hidden className={cn('size-3.5', item.pinned && 'fill-current')} />
                    {t('result.keep')}
                  </button>
                )}
              </li>
            ))}
        </ul>
      </Card>
    </div>
  );
}
