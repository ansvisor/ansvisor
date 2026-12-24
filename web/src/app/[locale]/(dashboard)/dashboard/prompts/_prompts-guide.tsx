'use client';

import { useEffect, useState } from 'react';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { ArrowRight, Check, Info, PartyPopper, Sparkles } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { buttonVariants } from '@/components/ui/button-variants';
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from '@/components/ui/popover';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet';
import { getGettingStartedFacts, setPromptsGuideStep } from '@/lib/actions/getting-started';
import {
  GUIDE_STEP_TARGET,
  PROMPTS_GUIDE_COUNTED,
  PROMPTS_GUIDE_MARKED,
  PROMPTS_GUIDE_STEPS,
  promptsGuideDone,
  promptsGuideProgress,
  promptsGuideSkipped,
  type PromptsGuideStepKey,
} from '@/lib/prompts-guide';
import { cn } from '@/lib/utils';

/** "How Ansvisor works", its five numbered steps in order. */
const HOW_STEPS = ['find', 'pick', 'ask', 'data', 'next'] as const;

const NUM_CLASS =
  'inline-flex size-[1.375rem] flex-none items-center justify-center rounded-full bg-muted text-xs font-semibold';

/**
 * The (i) beside the Prompts page's title: "What's a prompt?" and how
 * Ansvisor works, with a button to the guide, "How to find the best
 * prompts" (lib/prompts-guide.ts), a side sheet of ten steps. Each step's
 * button opens where it's done in one tab beside this one; a step the brand's
 * data shows as done is ticked, and any other can be skipped, so the guide
 * ends with Finish.
 */
export function PromptsInfo({ brandId }: { brandId: string | null }) {
  const t = useTranslations('prompts.info');
  const [popoverOpen, setPopoverOpen] = useState(false);
  const [guideOpen, setGuideOpen] = useState(false);

  return (
    <>
      <Popover open={popoverOpen} onOpenChange={setPopoverOpen}>
        <PopoverTrigger
          aria-label={t('button')}
          title={t('button')}
          data-action="prompts.info"
          className="inline-flex size-6 shrink-0 items-center justify-center rounded-full text-muted-foreground outline-none hover:bg-accent hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50"
        >
          <Info className="size-4" aria-hidden />
        </PopoverTrigger>
        <PopoverContent align="start" className="w-[min(28rem,calc(100vw-3rem))] text-sm">
          <PopoverTitle>{t('whatTitle')}</PopoverTitle>
          <p className="mt-1 text-muted-foreground">
            {t.rich('whatText', {
              example: (chunks) => <span className="text-foreground">{chunks}</span>,
            })}
          </p>

          <p className="mt-4 font-semibold">{t('howTitle')}</p>
          <div className="mt-2 flex items-start gap-2 rounded-lg border bg-muted/40 px-3 py-2 text-xs">
            <Sparkles className="mt-0.5 size-3.5 flex-none" aria-hidden />
            <b className="font-medium">{t('systemsLine')}</b>
          </div>
          <ol className="mt-3 space-y-2.5">
            {HOW_STEPS.map((key, i) => (
              <li key={key} className="flex gap-2.5">
                <span className={NUM_CLASS} aria-hidden>
                  {i + 1}
                </span>
                <span>
                  <b className="font-medium">{t(`steps.${key}.title`)}</b>{' '}
                  <span className="text-muted-foreground">
                    {t.rich(`steps.${key}.text`, {
                      b: (chunks) => <b className="text-foreground">{chunks}</b>,
                    })}
                  </span>
                </span>
              </li>
            ))}
          </ol>
          <Button
            type="button"
            className="mt-4 h-9 w-full justify-between px-3"
            data-action="prompts.openGuide"
            onClick={() => {
              setPopoverOpen(false);
              setGuideOpen(true);
            }}
          >
            {t('openGuide')}
            <ArrowRight className="rtl:-scale-x-100" aria-hidden />
          </Button>
        </PopoverContent>
      </Popover>
      <PromptsGuide brandId={brandId} open={guideOpen} onOpenChange={setGuideOpen} />
    </>
  );
}

type GuideRead = {
  brandId: string;
  done: Set<PromptsGuideStepKey>;
  skipped: Set<PromptsGuideStepKey>;
};

/**
 * The brand's done and skipped steps, read while the guide is open; none
 * until read, or when it can't be. `keep` adds a skip or a mark made here.
 */
function useGuideState(brandId: string | null, open: boolean) {
  const [read, setRead] = useState<GuideRead | null>(null);
  useEffect(() => {
    if (!open || !brandId) return;
    let cancelled = false;
    getGettingStartedFacts(brandId)
      .then((facts) => {
        if (!cancelled) {
          setRead({ brandId, done: promptsGuideDone(facts), skipped: promptsGuideSkipped(facts) });
        }
      })
      .catch(() => {
        // Nothing ticked: the steps still open where they're done.
      });
    return () => {
      cancelled = true;
    };
  }, [brandId, open]);
  const current = read && read.brandId === brandId ? read : null;
  const keep = (key: PromptsGuideStepKey, state: 'skipped' | 'done') =>
    setRead((prev): GuideRead | null => {
      if (!brandId) return prev;
      const base = prev && prev.brandId === brandId ? prev : null;
      const next: GuideRead = {
        brandId,
        done: new Set(base?.done),
        skipped: new Set(base?.skipped),
      };
      next[state].add(key);
      return next;
    });
  return { done: current?.done ?? null, skipped: current?.skipped ?? null, keep };
}

export function PromptsGuide({
  brandId,
  open,
  onOpenChange,
}: {
  brandId: string | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const t = useTranslations('prompts.guide');
  const { done, skipped, keep } = useGuideState(brandId, open);
  const progress = promptsGuideProgress(done ?? new Set(), skipped ?? new Set());
  const { total } = progress;
  const doneCount = progress.complete;
  const [saving, setSaving] = useState<PromptsGuideStepKey | null>(null);
  const save = async (key: PromptsGuideStepKey, state: 'skipped' | 'done') => {
    if (!brandId || saving) return;
    setSaving(key);
    const result = await setPromptsGuideStep(brandId, key, state).catch(() => ({
      ok: false as const,
    }));
    setSaving(null);
    if (result.ok) keep(key, state);
    else toast.error(t('saveFailed'));
  };
  const counted = PROMPTS_GUIDE_COUNTED;
  const soonSteps = PROMPTS_GUIDE_STEPS.filter((step) => step.href === null);

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent className="flex flex-col gap-0 p-0 data-[side=right]:w-full data-[side=right]:sm:max-w-[30rem]">
        <SheetHeader className="border-b p-5 pe-12">
          <SheetTitle className="font-semibold">{t('title')}</SheetTitle>
          <SheetDescription>{t('description')}</SheetDescription>
          <div className="mt-3 flex items-center gap-2 text-xs text-muted-foreground">
            <span
              role="progressbar"
              aria-label={t('progressLabel')}
              aria-valuemin={0}
              aria-valuemax={total}
              aria-valuenow={doneCount}
              className="h-1.5 w-40 overflow-hidden rounded-full bg-muted"
            >
              <span
                className="block h-full bg-primary transition-[width]"
                style={{ width: `${(doneCount / total) * 100}%` }}
              />
            </span>
            <span data-guide-progress className="tabular-nums">
              {t('progress', { done: doneCount, total })}
            </span>
          </div>
        </SheetHeader>
        <div className="flex-1 space-y-4 overflow-y-auto p-5 text-sm">
          {progress.finished && (
            <div
              data-guide-finished
              className="flex items-start gap-3 rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3 dark:border-emerald-400/30 dark:bg-emerald-400/10"
            >
              <PartyPopper
                className="mt-0.5 size-4 flex-none text-emerald-700 dark:text-emerald-400"
                aria-hidden
              />
              <div className="min-w-0 flex-1">
                <p className="font-medium">{t('finishedTitle')}</p>
                <p className="text-xs text-muted-foreground">{t('finishedText')}</p>
              </div>
              <Button size="sm" className="h-8 flex-none" onClick={() => onOpenChange(false)}>
                {t('finish')}
              </Button>
            </div>
          )}
          <ol className="space-y-2">
            {counted.map(({ key, href }, i) => {
              const isDone = Boolean(done?.has(key));
              const isSkipped = !isDone && Boolean(skipped?.has(key));
              const marks = PROMPTS_GUIDE_MARKED.has(key);
              return (
                <li
                  key={key}
                  data-guide-step={key}
                  data-done={isDone || undefined}
                  data-skipped={isSkipped || undefined}
                  className="flex items-start gap-3 rounded-xl border p-3"
                >
                  <span
                    className={cn(NUM_CLASS, isDone && 'bg-primary text-primary-foreground')}
                    aria-hidden
                  >
                    {isDone ? <Check className="size-3.5" /> : i + 1}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p
                      className={cn(
                        'font-medium',
                        (isDone || isSkipped) && 'text-muted-foreground',
                        isDone && 'line-through',
                      )}
                    >
                      {t(`steps.${key}.title`)}
                    </p>
                    <p className="text-xs text-muted-foreground">{t(`steps.${key}.text`)}</p>
                  </div>
                  {isDone ? (
                    <span className="flex-none text-xs text-muted-foreground">{t('done')}</span>
                  ) : (
                    <div className="flex flex-none flex-col items-end gap-1">
                      {/* Every step opens in the same tab beside this one, so the guide stays open here. */}
                      <a
                        href={href ?? undefined}
                        target={GUIDE_STEP_TARGET}
                        className={cn(
                          buttonVariants({ variant: 'outline', size: 'sm' }),
                          'h-8 px-2.5 text-xs',
                        )}
                      >
                        {t(`steps.${key}.cta`)}
                      </a>
                      {isSkipped ? (
                        <span className="text-[11px] text-muted-foreground">{t('skipped')}</span>
                      ) : (
                        <button
                          type="button"
                          data-guide-skip={key}
                          disabled={!brandId || saving !== null}
                          onClick={() => void save(key, marks ? 'done' : 'skipped')}
                          className="text-[11px] text-muted-foreground underline-offset-2 hover:text-foreground hover:underline disabled:opacity-50"
                        >
                          {marks ? t('markDone') : t('skip')}
                        </button>
                      )}
                    </div>
                  )}
                </li>
              );
            })}
          </ol>
          {soonSteps.length > 0 && (
            <div className="space-y-2">
              <p className="text-xs font-medium text-muted-foreground">{t('comingSoon')}</p>
              <ul className="space-y-2">
                {soonSteps.map(({ key }) => (
                  <li
                    key={key}
                    data-guide-step={key}
                    className="flex items-start gap-3 rounded-xl border p-3 opacity-60"
                  >
                    <div className="min-w-0 flex-1">
                      <p className="font-medium">{t(`steps.${key}.title`)}</p>
                      <p className="text-xs text-muted-foreground">{t(`steps.${key}.text`)}</p>
                    </div>
                    <span className="flex-none rounded-full border px-2 py-0.5 text-[11px] text-muted-foreground">
                      {t('comingSoon')}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
        <SheetFooter className="mt-0 flex-row items-center justify-between gap-3 border-t p-4 text-xs text-muted-foreground">
          <span>{t('footer')}</span>
          <Button
            variant="outline"
            size="sm"
            className="h-8 flex-none"
            data-action="prompts.closeGuide"
            onClick={() => onOpenChange(false)}
          >
            {progress.finished ? t('finish') : t('close')}
          </Button>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  );
}
