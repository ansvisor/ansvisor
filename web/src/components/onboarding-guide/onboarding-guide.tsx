'use client';

import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useTranslations } from 'next-intl';
import { X } from 'lucide-react';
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
  setGuide,
  stepAfter,
  stepBefore,
  useGuidePlace,
  type GuideStep,
} from '@/lib/onboarding/guide';
import { useWalk } from '@/lib/guide-walk';
import { isNewBrand } from '@/lib/onboarding/first-prompts';
import { getTrackingWindow } from '@/lib/visibility-reads';
import { useBrandStore } from '@/stores/use-brand-store';
import { TabRows, useWorkAreas, WorkRows } from './guide-rows';
import { GuideFinish } from './guide-windows';
import { useFirstWeekOn } from './use-first-week-on';
import { GuideCard, isCovered, useTargetBox } from './spotlight';

/** How long a page has to show what a step points at, before its card shows alone. */
const WAIT_MS = 3_000;
/** The left menu is there with the page, or, on a phone, not at all. */
const MENU_WAIT_MS = 500;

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
  const tNav = useTranslations('nav');
  const tTabs = useTranslations('brandVisibility.tabs');
  const router = useRouter();
  const pathname = usePathname();
  const brandId = useBrandStore((s) => s.activeBrandId);
  const place = useGuidePlace(brandId);
  const active = place && !place.off ? place.step : null;
  const brandName = useBrandStore((s) => s.brands.find((b) => b.id === brandId)?.name ?? '');
  const panel = useChatPanel();
  const walking = useWalk() !== null;
  // A new brand has its first week's bar instead (first-week.tsx).
  const inWeek = useFirstWeekOn();
  const [firstArea] = useWorkAreas();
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

  // Nothing to point at (no answers yet, a hidden column): the card shows
  // alone, so the guide never ends in silence.
  const [alone, setAlone] = useState<GuideStep | null>(null);
  const looksFor = onPage && step && GUIDE_PLACES[step].target && !box ? step : null;
  useEffect(() => {
    if (!looksFor) return;
    let waited = 0;
    const timer = setInterval(() => {
      waited = isCovered() ? 0 : waited + 250;
      const wait = looksFor === 'execution' ? MENU_WAIT_MS : WAIT_MS;
      setAlone(waited >= wait ? looksFor : null);
    }, 250);
    return () => {
      clearInterval(timer);
      setAlone(null);
    };
  }, [looksFor]);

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

  // The Guide is doing one thing together with the person: this waits.
  if (!brandId || !step || walking || inWeek) return null;

  const progress = t('progress', { n: GUIDE_STEPS.indexOf(step) + 1, total: GUIDE_COUNT });
  const before = stepBefore(step);
  const back = () => {
    go(before, 'back');
    const path = before && GUIDE_PLACES[before].path;
    if (path && !onStepPage(before, pathname)) router.push(path);
  };
  const leaveTo = (next: GuideStep | null, href: string) => {
    go(next, 'open');
    router.push(href);
  };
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

  if (!box && alone !== step) return null;
  // A step asks for a press, but nobody has to: Next goes past it, and past
  // the side panel that press opens.
  const onNext = () => {
    if (step !== 'positions' && step !== 'answers') return go(after(step), 'next');
    go('visibility', 'next');
    router.push(GUIDE_PLACES.visibility.path!);
  };
  if (step === 'execution') {
    return createPortal(
      <GuideCard
        key={step}
        box={box}
        beside
        wide
        progress={progress}
        title={t('execution.title')}
        body={
          <>
            <p>
              {t('execution.body', {
                overview: tTabs('overview'),
                mentions: tTabs('mentions'),
                citations: tTabs('citations'),
              })}
            </p>
            <WorkRows onPick={(href) => leaveTo(after(step), href)} />
          </>
        }
        skip={t('skip')}
        onSkip={() => go(null, 'skip')}
        back={t('back')}
        onBack={back}
        other={{ label: t('execution.explore'), onClick: () => go(null, 'explore') }}
        next={firstArea ? t('execution.open', { area: tNav(firstArea.key) }) : t('next')}
        onNext={() => (firstArea ? leaveTo(after(step), firstArea.href) : go(after(step), 'next'))}
      />,
      document.body,
    );
  }
  const body = t(`steps.${step}.body`);
  return createPortal(
    <GuideCard
      key={step}
      box={box}
      progress={progress}
      wide={step === 'visibility'}
      title={t(`steps.${step}.title`)}
      body={
        step === 'visibility' ? (
          <>
            <p>{body}</p>
            <TabRows />
          </>
        ) : (
          body
        )
      }
      skip={t('skip')}
      onSkip={() => go(null, 'skip')}
      back={step === GUIDE_STEPS[0] ? null : t('back')}
      onBack={back}
      next={step === 'pick' ? t('startPicking') : step === 'ask' ? t('done') : t('next')}
      onNext={onNext}
    />,
    document.body,
  );
}
