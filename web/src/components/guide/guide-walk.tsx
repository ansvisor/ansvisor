'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useTranslations } from 'next-intl';
import { Check, Play, X } from 'lucide-react';
import { strong, useGuideNames } from '@/components/guide/use-guide-names';
import { GuideCard, useTargetBox } from '@/components/onboarding-guide/spotlight';
import { Button } from '@/components/ui/button';
import { usePathname, useRouter } from '@/i18n/navigation';
import { track } from '@/lib/analytics';
import {
  findAt,
  findNamed,
  isPressed,
  markTopicDone,
  setWalk,
  type WalkPlace,
} from '@/lib/guide-walk';
import { GUIDE_WALKS, topicAfter, walkStart, type WalkStop } from '@/lib/guide-walks';

/** How long a page or a window has to show a stop's part before its words show alone. */
const WAIT_MS = 900;
/** And before the card says it isn't there. */
const GIVE_UP_MS = 4500;

/** Where the Editor sends someone with no draft open, and a draft on it. */
const LIBRARY = '/dashboard/content/library';
const DRAFT = 'tbody a[href*="/dashboard/content/editor/"]';

/** The part of the page a stop lights, and where it is now. */
function usePart(selector?: string, name?: string) {
  const look = useCallback(
    () => (selector ? findAt(selector) : name ? findNamed(name) : null),
    [selector, name],
  );
  return { look, box: useTargetBox(name || selector ? look : null) };
}

/**
 * One Guide topic done together on the real page (lib/guide-walks.ts): the
 * button to press is lit, its step's words beside it, and pressing it goes on
 * to the next. Nothing is ever pressed for the person, each stop can be
 * skipped, and one whose part isn't on their page says so.
 */
export function GuideWalk({ place }: { place: WalkPlace }) {
  const t = useTranslations('guide');
  const router = useRouter();
  const names = useGuideNames();
  const { topic } = place;
  const stops = GUIDE_WALKS[topic] ?? [];
  const stop = stops[place.stop] as WalkStop | undefined;
  /** Stops that were done, not skipped. */
  const taken = useRef(0);

  // What is done in a draft needs one open: until then, a draft is lit.
  const needsDraft =
    usePathname() === LIBRARY &&
    walkStart(topic) === '/dashboard/content/editor' &&
    stop?.name !== 'newPage';
  const name = needsDraft ? undefined : stop?.name && names[stop.name];
  const selector = needsDraft ? DRAFT : stop?.at;
  const { look, box } = usePart(selector, name);
  const [pressed, setPressed] = useState(false);
  const [waited, setWaited] = useState(0);
  const points = Boolean(name || selector);
  const found = box !== null;

  useEffect(() => {
    // Whether what is lit is pressed or only looked at is known once it is on screen.
    const el = found ? look() : null;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setPressed(Boolean(el && !needsDraft && !stop?.look && (stop?.at || isPressed(el))));
  }, [found, look, stop, needsDraft]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- a new stop waits afresh
    setWaited(0);
    if (found) return;
    const soon = setTimeout(() => setWaited(1), WAIT_MS);
    const late = setTimeout(() => setWaited(2), GIVE_UP_MS);
    return () => {
      clearTimeout(soon);
      clearTimeout(late);
    };
  }, [place.stop, found]);

  // What shows only when it is pointed at (a chat's ⋯) shows meanwhile.
  useEffect(() => {
    document.documentElement.dataset.guideWalking = '';
    return () => {
      delete document.documentElement.dataset.guideWalking;
    };
  }, []);

  const go = (how: 'press' | 'next' | 'skip') => {
    track('guide_walk', { topic, stop: place.stop, how });
    if (how !== 'skip') taken.current += 1;
    const last = place.stop + 1 >= stops.length;
    // Skipped from end to end: there is nothing to say well done for.
    if (last && taken.current === 0) return setWalk(null);
    if (last) markTopicDone(topic);
    setWalk({ topic, stop: place.stop + 1 });
  };
  const goOn = useRef(go);
  useEffect(() => {
    goOn.current = go;
  });
  useEffect(() => {
    if (!pressed) return;
    const onClick = (event: MouseEvent) => {
      if (event.target instanceof Node && look()?.contains(event.target)) goOn.current('press');
    };
    // A question is sent with Enter as often as with its button.
    const onKey = (event: KeyboardEvent) => {
      const sends = selector?.includes('composer.send') && event.key === 'Enter';
      if (sends && !event.shiftKey && event.target instanceof HTMLTextAreaElement)
        goOn.current('press');
    };
    document.addEventListener('click', onClick, true);
    document.addEventListener('keydown', onKey, true);
    return () => {
      document.removeEventListener('click', onClick, true);
      document.removeEventListener('keydown', onKey, true);
    };
  }, [pressed, look, selector]);

  const close = () => {
    track('guide_walk', { topic, stop: place.stop, how: 'close' });
    setWalk(null);
  };

  /** Back to the topic's clip. */
  const watch = () => {
    setWalk(null);
    router.push(`/dashboard/guide?topic=${topic}`);
  };

  if (!stop) {
    const next = topicAfter(topic);
    const nextPage = next && walkStart(next);
    return createPortal(
      <div
        data-guide-walk="end"
        role="status"
        className="fixed inset-x-3 bottom-4 z-[61] mx-auto w-96 max-w-[calc(100vw-1.5rem)] rounded-xl border bg-card p-4 text-sm text-card-foreground shadow-xl"
      >
        <div className="flex items-start gap-2.5">
          <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-emerald-600 text-white dark:bg-emerald-500">
            <Check className="size-3.5" strokeWidth={3} aria-hidden />
          </span>
          <div className="min-w-0 flex-1">
            <h2 className="text-base font-semibold">{t('walk.wellDone')}</h2>
            <p className="text-muted-foreground">{t(`topics.${topic}.title`, names)}</p>
          </div>
          <button
            type="button"
            aria-label={t('walk.close')}
            onClick={close}
            className="rounded-md p-1 text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
          >
            <X className="size-3.5" aria-hidden />
          </button>
        </div>
        {next && nextPage && (
          <div className="mt-3 flex items-center justify-between gap-3 rounded-lg bg-muted px-3 py-2">
            <p className="min-w-0">
              <span className="block text-xs text-muted-foreground">{t('walk.upNext')}</span>
              <span className="font-medium">{t(`topics.${next}.title`, names)}</span>
            </p>
            <Button
              size="sm"
              className="shrink-0"
              onClick={() => {
                setWalk({ topic: next, stop: 0 });
                router.push(nextPage);
              }}
            >
              {t('walk.start')}
            </Button>
          </div>
        )}
        <Button size="sm" variant="outline" className="mt-3" onClick={watch}>
          {t('walk.backToGuide')}
        </Button>
      </div>,
      document.body,
    );
  }

  // Words alone show at once; what is looked for gets a moment to come up.
  if (!box && points && waited === 0) return null;
  const away = !box && points && waited === 2;
  return createPortal(
    <div data-guide-walk={topic}>
      <GuideCard
        key={`${place.stop}:${found}`}
        box={box}
        progress={t('walk.progress', { n: stop.step, total: stops.at(-1)?.step ?? 1 })}
        title={name || t(`topics.${topic}.title`, names)}
        body={
          <>
            <p>
              {needsDraft
                ? t('walk.openDraft')
                : t.rich(`topics.${topic}.s${stop.step}`, { ...names, b: strong })}
            </p>
            {away && !needsDraft && <p className="mt-2 text-xs">{t('walk.notHere')}</p>}
            <button
              type="button"
              onClick={watch}
              className="mt-2 inline-flex items-center gap-1 rounded-md text-xs font-medium text-foreground underline-offset-4 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
            >
              <Play className="size-3" aria-hidden />
              {t('walk.watchAgain')}
            </button>
          </>
        }
        skip={t('walk.close')}
        onSkip={close}
        back={pressed && box ? t('walk.skipStep') : null}
        onBack={() => go('skip')}
        next={needsDraft || (pressed && box) ? null : away ? t('walk.skipStep') : t('walk.next')}
        onNext={() => go(points && !box ? 'skip' : 'next')}
      />
    </div>,
    document.body,
  );
}
