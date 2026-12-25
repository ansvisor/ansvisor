'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { Check, Pencil, TriangleAlert, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { LoadingDots } from '@/components/ui/loading-dots';
import { Skeleton } from '@/components/ui/skeleton';
import { useUpgradeGate } from '@/components/providers/upgrade-gate';
import {
  FAQ_CHOSEN,
  addFaqSpare,
  approveFaqs,
  discardFaqs,
  editFaqQuestion,
  removeFaqQuestion,
  suggestFaqs,
  type FaqItem,
  type FaqSet,
  type FaqsResult,
} from '@/lib/content/faqs-client';
import {
  ContentUse,
  NumberDot,
  PageBanner,
  PageRail,
  RailAndPanel,
  SourceChips,
  Working,
  useFaqsFailure,
  useReason,
  type FaqAllowance,
} from './_parts';
import { useSets } from './_use-sets';
import type { StepProps } from './_steps';

const STATUSES = ['queued', 'measuring', 'review', 'failed'] as const;
const chosenOf = (set: FaqSet) => set.items.filter((i) => i.kind === 'chosen');

/** Step 2: each page's questions, to approve. Nothing is answered before. */
export function QuestionsStep({
  brandId,
  canManage,
  go,
  onChange,
  setId,
  allowance,
}: StepProps & { setId: string; allowance: FaqAllowance }) {
  const t = useTranslations('content.faqs');
  const tActions = useTranslations('readOnly.actions');
  const fail = useFaqsFailure();
  const reason = useReason();
  const { guard } = useUpgradeGate();
  const { sets, failed, reload, replace } = useSets(brandId, STATUSES);
  const [activeId, setActiveId] = useState(setId);
  const [busy, setBusy] = useState<string | null>(null);

  if (sets === null) {
    return failed ? (
      <p className="py-10 text-center text-sm text-destructive">{t('errors.failed')}</p>
    ) : (
      <Skeleton className="h-96 w-full" />
    );
  }
  if (!sets.length) {
    return (
      <Card className="items-center py-14 text-center">
        <p className="text-sm text-muted-foreground">{t('questions.empty')}</p>
        <Button variant="outline" onClick={() => go('pages')}>
          {t('steps.pages')}
        </Button>
      </Card>
    );
  }
  const active = sets.find((s) => s.id === activeId) ?? sets[0];
  const review = sets.filter((s) => s.status === 'review' && chosenOf(s).length > 0);
  const chosen = chosenOf(active);
  const spares = active.items.filter((i) => i.kind === 'spare');

  const gated = (run: () => Promise<unknown>) =>
    guard(() => void run(), { action: tActions('faqs') });

  const change = (id: string, run: () => Promise<FaqsResult<{ set: FaqSet | null }>>) =>
    gated(async () => {
      setBusy(id);
      const result = await run();
      setBusy(null);
      if (result.ok) replace(result.value.set);
      else fail(result);
    });

  const approve = (ids: string[], key: string) =>
    gated(async () => {
      setBusy(key);
      const result = await approveFaqs(brandId, ids);
      setBusy(null);
      if (!result.ok) return fail(result);
      onChange();
      // The last ones approved: their answers are the next thing to see.
      if (review.every((s) => ids.includes(s.id))) go('answers', ids[0]);
      else reload();
    });

  const discard = gated(async () => {
    setBusy('discard');
    const result = await discardFaqs(brandId, active.id);
    setBusy(null);
    if (!result.ok) return fail(result);
    toast.success(t('questions.discarded'));
    setActiveId('');
    onChange();
    reload();
  });

  const retry = gated(async () => {
    setBusy('retry');
    const { url, type } = active.page;
    const result = await suggestFaqs(brandId, [{ url, type }]);
    setBusy(null);
    if (!result.ok) return fail(result);
    setActiveId('');
    onChange();
    reload();
  });

  return (
    <RailAndPanel
      rail={
        <PageRail
          sets={sets}
          activeId={active.id}
          onPick={setActiveId}
          note={(set) =>
            set.status === 'review' ? (
              t('questions.count', {
                chosen: chosenOf(set).length,
                spares: set.items.length - chosenOf(set).length,
              })
            ) : set.status === 'failed' ? (
              <span className="text-red-700 dark:text-red-400">{t('states.failed')}</span>
            ) : (
              <Working>{t('states.queued')}</Working>
            )
          }
        />
      }
    >
      <Card className="gap-0 overflow-hidden py-0">
        <PageBanner page={active.page} label={t('questions.forPage')}>
          {canManage && active.status === 'review' && (
            <>
              <Button variant="ghost" disabled={busy !== null} onClick={discard}>
                {busy === 'discard' && <LoadingDots />}
                {t('questions.discard')}
              </Button>
              <Button
                disabled={busy !== null || !chosen.length}
                onClick={approve([active.id], 'one')}
              >
                {busy === 'one' ? <LoadingDots /> : <Check aria-hidden />}
                {t('questions.approve')}
              </Button>
            </>
          )}
          {canManage && active.status === 'failed' && (
            <Button variant="outline" disabled={busy !== null} onClick={retry}>
              {t('retry')}
            </Button>
          )}
        </PageBanner>
        {active.status === 'failed' ? (
          <p className="px-4 py-10 text-center text-sm">{reason(active.error ?? '')}</p>
        ) : active.status !== 'review' ? (
          <div className="space-y-1 px-4 py-14 text-center text-sm">
            <p className="font-medium">
              <Working>{t('questions.preparing')}</Working>
            </p>
            <p className="text-muted-foreground">{t('questions.preparingHint')}</p>
          </div>
        ) : (
          <>
            {active.error && (
              <p
                role="status"
                className="flex items-start gap-2 border-b border-amber-200 bg-amber-50 px-4 py-2.5 text-sm text-amber-900 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-200"
              >
                <TriangleAlert aria-hidden className="mt-0.5 size-4 shrink-0" />
                {t('questions.notWritten', { reason: reason(active.error) })}
              </p>
            )}
            <SectionTitle
              title={t('questions.toPublish')}
              count={`${chosen.length} / ${FAQ_CHOSEN}`}
              hint={t('questions.toPublishHint')}
            />
            <ul className="divide-y">
              {chosen.map((item, i) => (
                <Question
                  key={item.id}
                  n={i + 1}
                  item={item}
                  canManage={canManage}
                  busy={busy !== null}
                  onSave={(value) => change(item.id, () => editFaqQuestion(item.id, value))()}
                  onRemove={change(item.id, () => removeFaqQuestion(item.id))}
                />
              ))}
            </ul>
            {spares.length > 0 && (
              <div className="border-t bg-muted/30">
                <SectionTitle
                  title={t('questions.spares')}
                  count={String(spares.length)}
                  hint={t('questions.sparesHint')}
                />
                <ul className="divide-y">
                  {spares.map((item) => (
                    <li key={item.id} className="flex items-start gap-3 px-4 py-2.5">
                      <span
                        aria-hidden
                        className="size-6 shrink-0 rounded-full border border-dashed border-foreground/40"
                      />
                      <div className="min-w-0 flex-1">
                        <p className="text-sm text-muted-foreground">{item.question}</p>
                        <SourceChips sources={item.sources} />
                      </div>
                      {canManage && (
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={busy !== null || chosen.length >= FAQ_CHOSEN}
                          aria-label={t('questions.addNamed', { question: item.question })}
                          onClick={change(item.id, () => addFaqSpare(item.id))}
                        >
                          {t('add')}
                        </Button>
                      )}
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </>
        )}
      </Card>
      {canManage && review.length > 0 && (
        <div className="mt-3 flex flex-wrap items-center gap-3">
          <p className="min-w-0 flex-1 basis-60 text-sm">
            <b className="font-semibold">
              {t('questions.total', {
                pages: review.length,
                questions: review.reduce((sum, s) => sum + chosenOf(s).length, 0),
              })}
            </b>{' '}
            <ContentUse allowance={allowance} pages={review.length} />
          </p>
          <span className="ms-auto flex gap-2">
            <Button variant="ghost" onClick={() => go('pages')}>
              {t('back')}
            </Button>
            <Button
              disabled={busy !== null}
              onClick={approve(
                review.map((s) => s.id),
                'all',
              )}
            >
              {busy === 'all' && <LoadingDots />}
              {t('questions.approveAll')}
            </Button>
          </span>
        </div>
      )}
    </RailAndPanel>
  );
}

function SectionTitle({ title, count, hint }: { title: string; count: string; hint: string }) {
  return (
    <div className="flex flex-wrap items-baseline gap-x-2 border-b px-4 py-2.5">
      <h3 className="text-sm font-semibold">{title}</h3>
      <span className="rounded-full bg-muted px-2 py-0.5 text-xs tabular-nums">{count}</span>
      <p className="text-xs text-muted-foreground">{hint}</p>
    </div>
  );
}

function Question({
  n,
  item,
  canManage,
  busy,
  onSave,
  onRemove,
}: {
  n: number;
  item: FaqItem;
  canManage: boolean;
  busy: boolean;
  onSave: (value: string) => void;
  onRemove: () => void;
}) {
  const t = useTranslations('content.faqs');
  const [value, setValue] = useState<string | null>(null);
  return (
    <li className="flex items-start gap-3 px-4 py-2.5">
      <NumberDot n={n} />
      {value !== null ? (
        <form
          className="flex min-w-0 flex-1 flex-wrap gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            onSave(value);
            setValue(null);
          }}
        >
          <Input
            autoFocus
            aria-label={t('questions.question')}
            value={value}
            maxLength={300}
            onChange={(e) => setValue(e.target.value)}
            className="min-w-0 flex-1 basis-60"
          />
          <Button type="submit" size="sm" disabled={!value.trim()}>
            {t('save')}
          </Button>
          <Button type="button" size="sm" variant="ghost" onClick={() => setValue(null)}>
            {t('cancel')}
          </Button>
        </form>
      ) : (
        <>
          <div className="min-w-0 flex-1">
            <p className="text-sm font-medium">{item.question}</p>
            <SourceChips sources={item.sources} />
            {item.needsInfo && (
              <p className="mt-1 flex items-center gap-1.5 text-xs text-amber-700 dark:text-amber-400">
                <TriangleAlert aria-hidden className="size-3.5 shrink-0" />
                {t('questions.needsInfo')}
              </p>
            )}
          </div>
          {canManage && (
            <span className="flex shrink-0">
              <Button
                size="icon-xs"
                variant="ghost"
                disabled={busy}
                aria-label={t('questions.editNamed', { question: item.question })}
                onClick={() => setValue(item.question)}
              >
                <Pencil aria-hidden />
              </Button>
              <Button
                size="icon-xs"
                variant="ghost"
                disabled={busy}
                aria-label={t('questions.removeNamed', { question: item.question })}
                onClick={onRemove}
              >
                <X aria-hidden />
              </Button>
            </span>
          )}
        </>
      )}
    </li>
  );
}
