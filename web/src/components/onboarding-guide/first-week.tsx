'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useTranslations } from 'next-intl';
import { ArrowRight, Check, CircleCheck, CircleX, TriangleAlert, X } from 'lucide-react';
import { usePlanContext } from '@/components/providers/plan-provider';
import { useSettingsNav } from '@/components/settings/settings-nav';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { useUserRole } from '@/hooks/use-user-role';
import { usePathname, useRouter } from '@/i18n/navigation';
import { markFirstWeekStep } from '@/lib/actions/first-week';
import { track } from '@/lib/analytics';
import { useWalk } from '@/lib/guide-walk';
import {
  OPEN_KEYWORDS_EVENT,
  SEEN_STEPS,
  TEAM_WITH_ROLES,
  WEEK_PLACES,
  firstWeekDone,
  firstWeekSteps,
  nextOpenStep,
  onStepHome,
  onWeekPage,
  type FirstWeekFacts,
  type FirstWeekStep,
  type WeekStop,
} from '@/lib/onboarding/first-week';
import { openWeekStep, setWeek, useWeekPlace } from '@/lib/onboarding/first-week-place';
import { cn } from '@/lib/utils';
import { getFirstWeek } from '@/lib/visibility-reads';
import { useBrandStore } from '@/stores/use-brand-store';
import { GuideCard, canLight, find, useTargetBox } from './spotlight';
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

/** What is lit: a stop's part, or what stands in for it. */
interface Lit {
  at: number;
  instead: boolean;
  /** The stop before it that can be gone back to: on this page and not under a window. */
  back: number | null;
  /** Whether a later one of this page's can be gone to without pressing this one. */
  ahead: boolean;
}

/**
 * Which stop is lit: the one the person is at, or a later one when that isn't
 * on the page. The stops of the step's other pages are passed by at once.
 */
function useLitStop(stops: readonly WeekStop[], from: number, home: boolean): Lit | null {
  const [lit, setLit] = useState<Lit | null>(null);
  useEffect(() => {
    let waited = 0;
    const here = (stop: WeekStop, i: number) => i >= from && !stop.under === home;
    const first = stops.findIndex(here);
    const look = () => {
      // A button that can't be pressed yet isn't pointed at.
      const works = (stop: WeekStop) => !stop.press || !find(stop.target)?.matches(':disabled');
      const ready = (stop: WeekStop) =>
        !stop.under === home && canLight(stop.target) && works(stop);
      const ahead = stops.findIndex((stop, i) => i >= from && ready(stop));
      waited = ahead === first ? 0 : waited + LOOK_MS;
      const late = waited >= WAIT_MS;
      const stand = stops[first]?.instead;
      // What the last press opened was closed again: that press once more.
      const again = stops[from - 1];
      const spot =
        first === -1
          ? null
          : ahead === first
            ? { at: first, instead: false }
            : (late || stand?.now) && stand && canLight(stand.target)
              ? { at: first, instead: true }
              : late && ahead > first
                ? { at: ahead, instead: false }
                : late && again?.press && ready(again)
                  ? { at: from - 1, instead: false }
                  : null;
      const next: Lit | null = spot && {
        ...spot,
        back: stops.slice(0, spot.at).findLastIndex(ready),
        ahead: stops.slice(spot.at + 1).some(ready),
      };
      if (next?.back === -1) next.back = null;
      setLit((was) =>
        was?.at === next?.at &&
        was?.instead === next?.instead &&
        was?.back === next?.back &&
        was?.ahead === next?.ahead
          ? was
          : next,
      );
    };
    const soon = requestAnimationFrame(look);
    const timer = setInterval(look, LOOK_MS);
    return () => {
      cancelAnimationFrame(soon);
      clearInterval(timer);
      setLit(null);
    };
  }, [stops, from, home]);
  return lit;
}

/** Whether the box pointed at has something in it. */
function useFilled(selector: string | null): boolean {
  const [filled, setFilled] = useState(false);
  useEffect(() => {
    if (!selector) return;
    const look = () => {
      const el = find(selector);
      setFilled(el instanceof HTMLTextAreaElement && el.value.trim() !== '');
    };
    const timer = setInterval(look, LOOK_MS);
    return () => clearInterval(timer);
  }, [selector]);
  return filled;
}

/** A new brand's first week over every page: its bar, and the step's cards on the step's page. */
export function FirstWeek() {
  const on = useFirstWeekOn();
  const brandId = useBrandStore((s) => s.activeBrandId);
  // Not while another brand is being added: its Continue would leave that setup.
  const adding = usePathname() === '/dashboard/brands/new';
  return on && brandId && !adding ? <Week key={brandId} brandId={brandId} /> : null;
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
  const reading = kept !== null && !!WEEK_PLACES[kept].whole && onPage && !place.quiet;
  useEffect(() => {
    if (!read) return;
    const was = wasDone.current;
    wasDone.current = { step: kept, done: doneNow };
    // Its cards aren't over yet: `past` goes on after the last.
    if (reading) return;
    if (doneNow && next && was.step === kept && !was.done) {
      setWeek(brandId, { step: next, stop: 0, quiet: false });
    }
  }, [read, kept, doneNow, next, reading, brandId]);

  const hrefOf = (each: FirstWeekStep) =>
    each === 'team' && !settings.includes('team') ? TEAM_WITH_ROLES : WEEK_PLACES[each].href;
  const open = (each: FirstWeekStep, how: string) => {
    track('first_week', { step: each, how });
    openWeekStep(brandId, each);
    if (!onStepHome(each, pathname)) router.push(hrefOf(each));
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
    const home = onStepHome(step, pathname);
    // Past a page's last: what is left is on another of the step's pages.
    const rest = stops.slice(stop + 1);
    if (rest.length > 0) {
      setWeek(brandId, { stop: stop + 1 });
      const back = rest.find((each) => !each.under);
      if (!home && back && !rest.some((each) => each.under && canLight(each.target))) {
        router.push(back.href ?? hrefOf(step));
      }
      return;
    }
    const whole = WEEK_PLACES[step].whole && done.has(step);
    if (!SEEN_STEPS.has(step)) {
      const on = whole ? nextOpenStep(steps, done, step) : null;
      return setWeek(brandId, on ? { step: on, stop: 0, quiet: false } : { quiet: true });
    }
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
          // Lit with what the step's card points at, but never over a window: a tall
          // one reaches the bar, which would hide its title and close button.
          coaching && 'relative z-[61] [body:has([data-slot=dialog-overlay])_&]:z-auto',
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
          more={facts ? Math.max(0, facts.goal - facts.tracked) : 0}
          home={onStepHome(step, pathname)}
          onPast={past}
          onBack={(stop) => {
            track('first_week', { step, stop, how: 'back' });
            setWeek(brandId, { stop });
          }}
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
  more,
  home,
  onPast,
  onBack,
  onClose,
}: {
  step: FirstWeekStep;
  stops: readonly WeekStop[];
  at: number;
  /** How many of the first prompts are still to pick. */
  more: number;
  /** On the step's own page, not one under it. */
  home: boolean;
  onPast: (stop: number, how: string) => void;
  /** Back to a stop. */
  onBack: (stop: number) => void;
  onClose: () => void;
}) {
  const t = useTranslations('firstWeek');
  const tTabs = useTranslations('brandVisibility.tabs');
  const tContent = useTranslations('content');
  const tAudit = useTranslations('audit');
  const tFrom = useTranslations('prompts.suggestions.from');
  const tNav = useTranslations('nav');
  const tSettings = useTranslations('settings');
  const found = useLitStop(stops, at, home);
  const lit = found?.at ?? null;
  const own = lit === null ? null : stops[lit];
  // What stands in for it is only looked at.
  const stop: WeekStop | null = found?.instead && own?.instead ? own.instead : own;
  const target = stop?.target ?? null;
  const box = useTargetBox(target);
  const words = useCallback(
    (key: string, part: 'title' | 'body') =>
      t(`stops.${step}.${key}.${part}`, {
        more,
        overview: tTabs('overview'),
        mentions: tTabs('mentions'),
        citations: tTabs('citations'),
        brief: tContent('generateBrief'),
        write: tContent('writeThis.menu'),
        run: tAudit('runAudit'),
        pages: tAudit('lists.pages'),
        issues: tAudit('lists.issues'),
        fanout: tFrom('fanout'),
        followUps: tFrom('follow_up'),
        traffic: tNav('traffic'),
        invite: tSettings('team_inviteMember'),
      }),
    [t, tTabs, tContent, tAudit, tFrom, tNav, tSettings, step, more],
  );

  // What it asks to press, pressed by the person: on to the next.
  const pressed = useRef<() => void>(() => undefined);
  useEffect(() => {
    pressed.current = () => lit !== null && onPast(lit, 'press');
  });
  const pressTarget = stop?.press ? (stop.pressOn ?? target) : null;
  const field = stop?.pressOn ? target : null;
  useEffect(() => {
    if (!pressTarget) return;
    const onClick = (event: MouseEvent) => {
      if (event.target instanceof Element && event.target.closest(pressTarget)) pressed.current();
    };
    // Enter in the lit field is its button's press.
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Enter' || !field || !(event.target instanceof HTMLInputElement)) return;
      if (event.target.closest(field)) pressed.current();
    };
    document.addEventListener('click', onClick, true);
    document.addEventListener('keydown', onKey, true);
    return () => {
      document.removeEventListener('click', onClick, true);
      document.removeEventListener('keydown', onKey, true);
    };
  }, [pressTarget, field]);

  const filled = useFilled(stop?.fill ? target : null);

  if (!stop || !found || lit === null || !box) return null;
  const last = lit + 1 === stops.length;
  const { back } = found;
  return createPortal(
    <GuideCard
      key={stop.key}
      box={box}
      beside={stop.beside}
      progress={`${lit + 1} / ${stops.length}`}
      title={words(stop.key, 'title')}
      body={
        <>
          <p className="whitespace-pre-line">{words(stop.key, 'body')}</p>
          {step === 'audit' && stop.key === 'example' && <ExampleAudit />}
        </>
      }
      skip={t('close')}
      onSkip={onClose}
      back={back === null ? null : t('back')}
      onBack={() => back !== null && onBack(back)}
      // Left out where nothing would come after it: the card would only go away.
      other={
        stop.press && !stop.go && (last || found.ahead)
          ? { label: t('skipStop'), onClick: () => onPast(lit, 'skip') }
          : undefined
      }
      next={stop.go || !stop.press ? (last ? t('gotIt') : t('nextStop')) : null}
      nextOff={stop.fill && !filled}
      // A press that only opens something is done by Next too: it is heard above.
      onNext={() => (stop.go && target ? find(target)?.click() : onPast(lit, 'next'))}
    />,
    document.body,
  );
}

/** What an audit's result looks like, for someone who has none yet; marked as an example. */
function ExampleAudit() {
  const t = useTranslations('firstWeek.exampleAudit');
  const lines = [
    { key: 'ok', Icon: CircleCheck, tone: 'text-emerald-600 dark:text-emerald-400' },
    { key: 'warn', Icon: TriangleAlert, tone: 'text-amber-600 dark:text-amber-400' },
    { key: 'bad', Icon: CircleX, tone: 'text-red-600 dark:text-red-400' },
  ] as const;
  return (
    <div data-slot="example-audit" className="mt-3 rounded-lg border bg-muted/40 p-3 text-xs">
      <div className="flex items-center justify-between gap-2">
        <Badge variant="outline">{t('label')}</Badge>
        <span className="text-foreground tabular-nums">
          <span className="text-lg font-semibold">64</span>/100
        </span>
      </div>
      <ul className="mt-2 flex flex-col gap-1.5">
        {lines.map(({ key, Icon, tone }) => (
          <li key={key} className="flex items-start gap-1.5">
            <Icon className={cn('mt-px size-3.5 shrink-0', tone)} aria-hidden />
            <span>{t(key)}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
