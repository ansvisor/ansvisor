'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useTranslations } from 'next-intl';
import { ArrowRight, Check, X } from 'lucide-react';
import { usePlanContext } from '@/components/providers/plan-provider';
import { useSettingsNav } from '@/components/settings/settings-nav';
import { Button } from '@/components/ui/button';
import { useUserRole } from '@/hooks/use-user-role';
import { usePathname, useRouter } from '@/i18n/navigation';
import { markFirstWeekStep } from '@/lib/actions/first-week';
import { track } from '@/lib/analytics';
import { useWalk } from '@/lib/guide-walk';
import {
  OPEN_KEYWORDS_EVENT,
  SEEN_STEPS,
  WEEK_PLACES,
  firstWeekDone,
  firstWeekSteps,
  nextOpenStep,
  onWeekPage,
  type FirstWeekFacts,
  type FirstWeekStep,
  type WeekStop,
} from '@/lib/onboarding/first-week';
import { openWeekStep, setWeek, useWeekPlace } from '@/lib/onboarding/first-week-place';
import { cn } from '@/lib/utils';
import { getFirstWeek } from '@/lib/visibility-reads';
import { useBrandStore } from '@/stores/use-brand-store';
import { GuideCard, canLight, useTargetBox } from './spotlight';
import { useFirstWeekOn } from './use-first-week-on';

/** How often what is done is read again on the page of the step being done. */
export const FACTS_POLL_MS = 20_000;
/** How often the page is looked at for the next thing to light. */
const LOOK_MS = 250;
/** How long a stop's part has to come up before a later one that is there goes first. */
const WAIT_MS = 3_000;

/** What the brand has done, read again as the person moves, and while they do a step. */
function useWeekFacts(brandId: string, pathname: string, watching: boolean) {
  const [read, setRead] = useState<{ brandId: string; facts: FirstWeekFacts } | null>(null);
  useEffect(() => {
    let cancelled = false;
    const look = () => {
      if (document.hidden) return;
      void getFirstWeek(brandId)
        .then((facts) => {
          if (!cancelled && facts) setRead({ brandId, facts });
        })
        .catch(() => undefined);
    };
    look();
    const timer = watching ? setInterval(look, FACTS_POLL_MS) : undefined;
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [brandId, pathname, watching]);
  return read?.brandId === brandId ? read.facts : null;
}

/** Which stop is lit: the one the person is at, or a later one when that isn't on the page. */
function useLitStop(stops: readonly WeekStop[], from: number): number | null {
  const [lit, setLit] = useState<number | null>(null);
  useEffect(() => {
    let waited = 0;
    const look = () => {
      const ahead = stops.findIndex((stop, i) => i >= from && canLight(stop.target));
      waited = ahead === from ? 0 : waited + LOOK_MS;
      setLit(ahead === from || (ahead > from && waited >= WAIT_MS) ? ahead : null);
    };
    const timer = setInterval(look, LOOK_MS);
    return () => {
      clearInterval(timer);
      setLit(null);
    };
  }, [stops, from]);
  return lit;
}

/** A new brand's first week over every page: its bar, and the step's cards on the step's page. */
export function FirstWeek() {
  const on = useFirstWeekOn();
  const brandId = useBrandStore((s) => s.activeBrandId);
  return on && brandId ? <Week key={brandId} brandId={brandId} /> : null;
}

function Week({ brandId }: { brandId: string }) {
  const t = useTranslations('firstWeek');
  const router = useRouter();
  const pathname = usePathname();
  const place = useWeekPlace(brandId);
  const walking = useWalk() !== null;
  const { isCloud, noCardTrial, trialCardSaved } = usePlanContext();
  const { canAdmin } = useUserRole();
  const settings = useSettingsNav().flatMap((group) => group.items.map((item) => item.id));
  const steps = firstWeekSteps({ canAdmin, isCloud });

  const watching = place.step !== null && onWeekPage(place.step, pathname);
  const facts = useWeekFacts(brandId, pathname, watching);
  const done = firstWeekDone(facts, place.marked, { onTrial: noCardTrial && !trialCardSaved });
  const kept = place.step && steps.includes(place.step) ? place.step : null;
  const step = kept ?? nextOpenStep(steps, done, null);
  const onPage = step !== null && onWeekPage(step, pathname);
  const allDone = steps.every((each) => done.has(each));

  // The step they are on got done, here or by a teammate: on to the next open
  // one. A step already done and opened again to look at stays.
  const doneNow = kept !== null && done.has(kept);
  const next = kept && doneNow ? nextOpenStep(steps, done, kept) : null;
  const wasDone = useRef<{ step: FirstWeekStep | null; done: boolean }>({
    step: null,
    done: false,
  });
  const read = facts !== null;
  useEffect(() => {
    if (!read) return;
    const was = wasDone.current;
    wasDone.current = { step: kept, done: doneNow };
    if (doneNow && next && was.step === kept && !was.done) {
      setWeek(brandId, { step: next, stop: 0, quiet: false });
    }
  }, [read, kept, doneNow, next, brandId]);

  const hrefOf = (each: FirstWeekStep) =>
    each === 'team' && !settings.includes('team')
      ? '/dashboard/settings/roles-access'
      : WEEK_PLACES[each].href;
  const open = (each: FirstWeekStep, how: string) => {
    track('first_week', { step: each, how });
    openWeekStep(brandId, each);
    if (!onWeekPage(each, pathname)) router.push(hrefOf(each));
    else if (each === 'keywords') window.dispatchEvent(new Event(OPEN_KEYWORDS_EVENT));
  };
  /** Gone through a step only looked at: done for the whole team. */
  const seen = (each: FirstWeekStep) => {
    setWeek(brandId, { marked: [...new Set([...place.marked, each])] });
    void markFirstWeekStep(brandId, each, 'done').catch(() => undefined);
  };
  const goOn = () => {
    if (!step) return;
    if (!onPage) return open(step, 'open');
    if (SEEN_STEPS.has(step)) seen(step);
    const after = nextOpenStep(steps, done, step);
    if (after) open(after, 'next');
  };
  const hide = (how: string) => {
    track('first_week', { step: step ?? 'end', how });
    setWeek(brandId, { off: true });
  };

  const stops = step ? WEEK_PLACES[step].stops : [];
  const coaching = kept !== null && onPage && !place.quiet && !walking && place.stop < stops.length;
  /** Past a stop; past the last, the step's cards are over. */
  const past = (stop: number, how: string) => {
    if (!step) return;
    track('first_week', { step, stop, how });
    if (stop + 1 < stops.length) return setWeek(brandId, { stop: stop + 1 });
    if (!SEEN_STEPS.has(step)) return setWeek(brandId, { quiet: true });
    seen(step);
    const after = nextOpenStep(steps, new Set([...done, step]), step);
    setWeek(brandId, after ? { step: after, stop: 0, quiet: false } : { quiet: true });
  };

  return (
    <>
      <nav
        data-slot="first-week"
        aria-label={t('label')}
        className={cn(
          '@container flex items-center gap-2 border-b bg-card px-4 py-1.5 text-[13px]',
          // Lit with what the step's card points at.
          coaching && 'relative z-[61]',
        )}
      >
        <ol className="flex min-w-0 flex-1 items-center gap-1 overflow-hidden">
          {steps.map((each, i) => {
            const current = each === step && !allDone;
            const ticked = done.has(each);
            return (
              <li
                key={each}
                // On a narrow bar only the one they are on: a later one would be cut off.
                className={cn(current || allDone ? 'shrink-0' : 'hidden min-w-7 @2xl:block')}
              >
                <button
                  type="button"
                  data-week-step={each}
                  data-done={ticked ? '' : undefined}
                  aria-current={current ? 'step' : undefined}
                  aria-label={
                    ticked ? t('nameDone', { name: t(`names.${each}`) }) : t(`names.${each}`)
                  }
                  title={t(`names.${each}`)}
                  onClick={() => open(each, 'pick')}
                  className={cn(
                    'flex h-8 w-full min-w-0 items-center gap-1.5 rounded-lg border border-transparent px-1.5 whitespace-nowrap outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset',
                    current
                      ? 'border-gold bg-gold/15 font-medium text-foreground'
                      : 'text-muted-foreground',
                  )}
                >
                  <span
                    className={cn(
                      'flex size-5 shrink-0 items-center justify-center rounded-full border text-[11px] tabular-nums',
                      ticked &&
                        'border-transparent bg-emerald-600 text-white dark:bg-emerald-500 dark:text-black',
                    )}
                  >
                    {ticked ? <Check className="size-3" strokeWidth={3} aria-hidden /> : i + 1}
                  </span>
                  {/* Its name beside it where the bar has room; always on the one they are on. */}
                  <span className={cn(!current && 'hidden min-w-0 truncate @6xl:block')}>
                    {t(`names.${each}`)}
                  </span>
                </button>
              </li>
            );
          })}
        </ol>
        {step && !allDone && (
          <span className="shrink-0 text-xs text-muted-foreground tabular-nums @2xl:hidden">
            {steps.indexOf(step) + 1} / {steps.length}
          </span>
        )}
        <Button size="sm" className="shrink-0" onClick={() => (allDone ? hide('finish') : goOn())}>
          {allDone ? t('finish') : onPage ? t('next') : t('continue')}
          {!allDone && <ArrowRight className="rtl:rotate-180" data-icon="inline-end" />}
        </Button>
        <Button
          size="icon-sm"
          variant="ghost"
          className="shrink-0 text-muted-foreground"
          aria-label={t('hide')}
          title={t('hide')}
          onClick={() => hide('hide')}
        >
          <X className="size-3.5" aria-hidden />
        </Button>
      </nav>
      {coaching && step && (
        <Coach
          key={step}
          step={step}
          stops={stops}
          at={place.stop}
          onPast={past}
          onClose={() => {
            track('first_week', { step, stop: place.stop, how: 'close' });
            setWeek(brandId, { quiet: true });
          }}
        />
      )}
    </>
  );
}

/** The step's card beside the real button, the rest of the page dimmed but still working. */
function Coach({
  step,
  stops,
  at,
  onPast,
  onClose,
}: {
  step: FirstWeekStep;
  stops: readonly WeekStop[];
  at: number;
  onPast: (stop: number, how: string) => void;
  onClose: () => void;
}) {
  const t = useTranslations('firstWeek');
  const tTabs = useTranslations('brandVisibility.tabs');
  const lit = useLitStop(stops, at);
  const stop = lit === null ? null : stops[lit];
  const target = stop?.target ?? null;
  const box = useTargetBox(target);
  const words = useCallback(
    (key: string, part: 'title' | 'body') =>
      t(`stops.${step}.${key}.${part}`, {
        overview: tTabs('overview'),
        mentions: tTabs('mentions'),
        citations: tTabs('citations'),
      }),
    [t, tTabs, step],
  );

  // What it asks to press, pressed by the person: on to the next.
  const pressed = useRef<() => void>(() => undefined);
  useEffect(() => {
    pressed.current = () => lit !== null && onPast(lit, 'press');
  });
  const pressTarget = stop?.press ? target : null;
  useEffect(() => {
    if (!pressTarget) return;
    const onClick = (event: MouseEvent) => {
      if (event.target instanceof Element && event.target.closest(pressTarget)) pressed.current();
    };
    document.addEventListener('click', onClick, true);
    return () => document.removeEventListener('click', onClick, true);
  }, [pressTarget]);

  if (!stop || lit === null || !box) return null;
  return createPortal(
    <GuideCard
      key={stop.key}
      box={box}
      progress={`${lit + 1} / ${stops.length}`}
      title={words(stop.key, 'title')}
      body={<p className="whitespace-pre-line">{words(stop.key, 'body')}</p>}
      skip={t('close')}
      onSkip={onClose}
      back={stop.press ? t('skipStop') : null}
      onBack={() => onPast(lit, 'skip')}
      next={stop.press ? null : lit + 1 === stops.length ? t('gotIt') : t('nextStop')}
      onNext={() => onPast(lit, 'next')}
    />,
    document.body,
  );
}
