'use client';

import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useTranslations } from 'next-intl';
import { ArrowRight, X } from 'lucide-react';
import { useChatPanel } from '@/components/chat/panel/chat-panel-context';
import { Button } from '@/components/ui/button';
import { useFirstAnswers } from '@/hooks/use-first-answers';
import { onFirstRunFinished } from '@/hooks/use-first-run';
import { usePathname, useRouter } from '@/i18n/navigation';
import { track } from '@/lib/analytics';
import {
  GUIDE_COUNT,
  GUIDE_PLACES,
  GUIDE_STEPS,
  onStepPage,
  placeCard,
  setGuide,
  stepAfter,
  stepBefore,
  useGuidePlace,
  type Box,
  type GuideStep,
} from '@/lib/onboarding/guide';
import { isNewBrand } from '@/lib/onboarding/first-prompts';
import { getTrackingWindow } from '@/lib/visibility-reads';
import { useBrandStore } from '@/stores/use-brand-store';
import { GuideExecution, GuideFinish } from './guide-windows';

/** How often the page is looked at again: what a card points at moves, and lists load. */
const LOOK_MS = 250;
/** The room between what is pointed at and its outline. */
const PAD = 6;

/** An open window's or side panel's cover over the page. */
const COVERS = '[data-slot="dialog-overlay"], [data-slot="sheet-overlay"]';

/** The first one on screen: a phone's and a desktop's copy can both be on the page. */
function find(selector: string): HTMLElement | null {
  return (
    [...document.querySelectorAll<HTMLElement>(selector)].find((el) => {
      const { width, height } = el.getBoundingClientRect();
      return width > 0 && height > 0;
    }) ?? null
  );
}

/** Its place in the window, followed as the page moves; null while it isn't there or a window is over it. */
function useTargetBox(selector: string | null): Box | null {
  const [box, setBox] = useState<Box | null>(null);
  useEffect(() => {
    if (!selector) return;
    let seen: HTMLElement | null = null;
    const look = () => {
      const el = find(selector);
      // What a step points at may be in the side panel that is open itself.
      if (!el || (find(COVERS) && !el.closest('[role="dialog"]'))) {
        seen = null;
        setBox(null);
        return;
      }
      if (el !== seen) {
        seen = el;
        el.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
      }
      const { left, top, width, height } = el.getBoundingClientRect();
      setBox((was) =>
        was && was.left === left && was.top === top && was.width === width && was.height === height
          ? was
          : { left, top, width, height },
      );
    };
    const first = requestAnimationFrame(look);
    const timer = setInterval(look, LOOK_MS);
    window.addEventListener('scroll', look, true);
    window.addEventListener('resize', look);
    return () => {
      cancelAnimationFrame(first);
      clearInterval(timer);
      window.removeEventListener('scroll', look, true);
      window.removeEventListener('resize', look);
      setBox(null);
    };
  }, [selector]);
  return box;
}

/**
 * Whether the brand's first answers are in, looked up only while the guide
 * waits for them. A new brand's run may be of its first few picks alone, so
 * there it is all its first prompts' results that count.
 */
function useAnswersIn(brandId: string | null, waits: boolean, pathname: string): boolean {
  const createdAt = useBrandStore((s) => s.brands.find((b) => b.id === brandId)?.createdAt);
  const [openedAt] = useState(() => Date.now());
  const isNew = isNewBrand(createdAt, openedAt);
  const first = useFirstAnswers(brandId, waits && isNew);
  const [inFor, setInFor] = useState<string | null>(null);
  const known = inFor === brandId;
  useEffect(() => {
    if (!brandId || !waits || known || isNew) return;
    let cancelled = false;
    void getTrackingWindow(brandId)
      .then((win) => {
        if (!cancelled && win?.lastRunAt) setInFor(brandId);
      })
      .catch(() => undefined);
    const stop = onFirstRunFinished((finished) => {
      if (finished === brandId) setInFor(brandId);
    });
    return () => {
      cancelled = true;
      stop();
    };
  }, [brandId, waits, known, isNew, pathname]);
  return isNew ? (first?.ready ?? false) : known && brandId !== null;
}

/**
 * The guided start over the app (lib/onboarding/guide): the step's card
 * beside what it points at, the rest of the page dimmed but still working.
 * On another page, a small bar at the foot leads to the step. Nothing shows
 * for a brand whose guide wasn't started, or was skipped.
 */
export function OnboardingGuide() {
  const t = useTranslations('onboardingGuide');
  const router = useRouter();
  const pathname = usePathname();
  const brandId = useBrandStore((s) => s.activeBrandId);
  const place = useGuidePlace(brandId);
  const active = place && !place.off ? place.step : null;
  const brandName = useBrandStore((s) => s.brands.find((b) => b.id === brandId)?.name ?? '');
  const panel = useChatPanel();
  const onPage = active !== null && onStepPage(active, pathname);

  const answersBox = useTargetBox(
    onPage && active === 'answers' ? (GUIDE_PLACES.answers.target ?? null) : null,
  );
  // Its side panel closed again: back to the button that opens it.
  const step: GuideStep | null =
    active === 'answers' && onPage && !answersBox ? 'positions' : active;
  const ownBox = useTargetBox(
    onPage && step && step !== 'answers' ? (GUIDE_PLACES[step].target ?? null) : null,
  );
  const box = step === 'answers' ? answersBox : ownBox;

  // Tracked is led to only once there are results to see on it.
  const waits = !onPage && (active === 'tracked' || active === 'positions' || active === 'answers');
  const ready = useAnswersIn(brandId, waits, pathname);

  /** The step after one; Ask Ansvisor's only where it is on the pages. */
  const after = (from: GuideStep): GuideStep | null => {
    const next = stepAfter(from);
    return next === 'ask' && !panel?.setup.enabled ? 'finish' : next;
  };
  const go = (next: GuideStep | null, how: string) => {
    if (!brandId || !step) return;
    track('onboarding_guide', { step, how });
    setGuide(brandId, next ? { step: next, off: false } : { step, off: true });
  };

  // What the step asks to press, pressed: the guide goes on. The first "+"
  // too: the rest are counted under the list.
  const pressed = useRef<() => void>(() => undefined);
  useEffect(() => {
    pressed.current = () => step && go(after(step), 'press');
  });
  const pressTarget =
    onPage && step && (GUIDE_PLACES[step].press || step === 'pick')
      ? (GUIDE_PLACES[step].target ?? null)
      : null;
  useEffect(() => {
    if (!pressTarget) return;
    const onClick = (event: MouseEvent) => {
      if (event.target instanceof Element && event.target.closest(pressTarget)) pressed.current();
    };
    document.addEventListener('click', onClick, true);
    return () => document.removeEventListener('click', onClick, true);
  }, [pressTarget]);

  if (!brandId || !step) return null;

  const progress = t('progress', { n: GUIDE_STEPS.indexOf(step) + 1, total: GUIDE_COUNT });
  const back = () => {
    go(before, 'back');
    const path = before && GUIDE_PLACES[before].path;
    if (path && !onStepPage(before, pathname)) router.push(path);
  };
  const leaveTo = (next: GuideStep | null, href: string) => {
    go(next, 'open');
    router.push(href);
  };
  if (step === 'execution') {
    return (
      <GuideExecution
        progress={progress}
        onPick={(href) => leaveTo(after(step), href)}
        onBack={back}
        onNext={() => go(after(step), 'next')}
        onSkip={() => go(null, 'skip')}
      />
    );
  }
  if (step === 'finish') {
    // Ask Ansvisor was pressed: the end waits until its panel is closed.
    if (panel?.open) return null;
    return (
      <GuideFinish
        brandName={brandName}
        onOpen={(href) => leaveTo(null, href)}
        onClose={() => go(null, 'finish')}
      />
    );
  }

  if (!onPage) {
    // Prompt Suggestions has the count of the first ones at its foot; and
    // there is nothing to show before the first answers.
    if (pathname === GUIDE_PLACES.pick.path) return null;
    if (waits && !ready) return null;
    const title =
      step === 'find' || step === 'pick'
        ? t('pickFirst')
        : waits
          ? t('ready')
          : t(`steps.${step}.title`);
    return createPortal(
      <div
        data-slot="guide-bar"
        role="status"
        className="fixed inset-x-3 bottom-4 z-40 mx-auto flex w-fit max-w-[calc(100vw-1.5rem)] items-center gap-3 rounded-xl bg-foreground py-2 ps-4 pe-2 text-sm text-background shadow-lg"
      >
        <span className="min-w-0 font-medium">{title}</span>
        <Button
          size="sm"
          variant="secondary"
          onClick={() => {
            track('onboarding_guide', { step, how: 'show' });
            router.push(GUIDE_PLACES[step].path ?? '/dashboard');
          }}
        >
          {t('showMe')}
        </Button>
        <button
          type="button"
          aria-label={t('hide')}
          onClick={() => go(null, 'hide')}
          className="rounded-md p-1.5 opacity-70 outline-none hover:opacity-100 focus-visible:ring-2 focus-visible:ring-background"
        >
          <X className="size-3.5" aria-hidden />
        </button>
      </div>,
      document.body,
    );
  }

  if (!box) return null;
  const before = stepBefore(step);
  return createPortal(
    <GuideCard
      key={step}
      box={box}
      progress={progress}
      title={t(`steps.${step}.title`)}
      body={t(`steps.${step}.body`)}
      skip={t('skip')}
      onSkip={() => go(null, 'skip')}
      back={step === GUIDE_STEPS[0] ? null : t('back')}
      onBack={back}
      next={
        GUIDE_PLACES[step].press && step !== 'ask'
          ? null
          : step === 'pick'
            ? t('startPicking')
            : step === 'ask'
              ? t('done')
              : t('next')
      }
      onNext={() => go(after(step), 'next')}
    />,
    document.body,
  );
}

function GuideCard({
  box,
  progress,
  title,
  body,
  skip,
  onSkip,
  back,
  onBack,
  next,
  onNext,
}: {
  box: Box;
  progress: string;
  title: string;
  body: string;
  skip: string;
  onSkip: () => void;
  back: string | null;
  onBack: () => void;
  /** Null when what it points at is pressed instead. */
  next: string | null;
  onNext: () => void;
}) {
  const card = useRef<HTMLDivElement>(null);
  const [at, setAt] = useState<{ left: number; top: number } | null>(null);
  const { left, top, width, height } = box;
  useLayoutEffect(() => {
    if (!card.current) return;
    setAt(
      placeCard(
        { left, top, width, height },
        { width: card.current.offsetWidth, height: card.current.offsetHeight },
        { width: window.innerWidth, height: window.innerHeight },
      ),
    );
  }, [left, top, width, height]);

  return (
    <div data-slot="onboarding-guide">
      {/* The rest of the page dimmed; every press goes through it. */}
      <div
        aria-hidden
        className="pointer-events-none fixed z-[60] rounded-xl shadow-[0_0_0_200vmax_rgb(0_0_0/0.45)] ring-3 ring-amber-400 dark:ring-amber-300"
        style={{
          left: left - PAD,
          top: top - PAD,
          width: width + PAD * 2,
          height: height + PAD * 2,
        }}
      />
      <div
        ref={card}
        role="dialog"
        aria-label={title}
        className="fixed z-[61] w-80 max-w-[calc(100vw-1.5rem)] rounded-xl border bg-card p-4 text-sm text-card-foreground shadow-xl"
        style={at ?? { left: 0, top: 0, visibility: 'hidden' }}
      >
        <div className="flex items-center justify-between text-xs text-muted-foreground">
          <span className="tabular-nums">{progress}</span>
          <button
            type="button"
            onClick={onSkip}
            className="rounded-sm outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
          >
            {skip}
          </button>
        </div>
        <h2 className="mt-2 text-base font-semibold">{title}</h2>
        <p className="mt-1 text-muted-foreground">{body}</p>
        {(back || next) && (
          <div className="mt-3 flex items-center justify-between gap-2">
            {back ? (
              <Button size="sm" variant="ghost" className="-ms-2" onClick={onBack}>
                {back}
              </Button>
            ) : (
              <span />
            )}
            {next && (
              <Button size="sm" onClick={onNext}>
                {next}
                <ArrowRight className="rtl:rotate-180" data-icon="inline-end" />
              </Button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
