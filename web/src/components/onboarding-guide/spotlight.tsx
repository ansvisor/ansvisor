'use client';

import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { ArrowRight } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { placeCard, type Box } from '@/lib/onboarding/guide';
import { cn } from '@/lib/utils';

/**
 * One thing on the page lit and the rest dimmed, with a card beside it: what
 * the guided start (onboarding-guide.tsx) and the Guide's "Do it together"
 * (components/guide/guide-walk.tsx) point with.
 */

/** How often the page is looked at again: what a card points at moves, and lists load. */
const LOOK_MS = 250;
/** The room between what is pointed at and its outline. */
const PAD = 6;

/** An open window's or side panel's cover over the page. */
const COVERS = '[data-slot="dialog-overlay"], [data-slot="sheet-overlay"]';

/** What is over such a cover: the window itself, and a menu or a list opened from it. */
const OVER_COVERS =
  '[role="dialog"], [role="alertdialog"], [role="menu"], [role="listbox"], [data-base-ui-portal]';

/** The first one on screen: a phone's and a desktop's copy can both be on the page. */
export function find(selector: string): HTMLElement | null {
  return (
    [...document.querySelectorAll<HTMLElement>(selector)].find((el) => {
      const { width, height } = el.getBoundingClientRect();
      return width > 0 && height > 0;
    }) ?? null
  );
}

/**
 * Its place in the window, followed as the page moves; null while it isn't
 * there or a window is over it. `target` is a selector, or what finds it: the
 * same function while it points at the same thing.
 */
export function useTargetBox(target: string | (() => HTMLElement | null) | null): Box | null {
  const [box, setBox] = useState<Box | null>(null);
  useEffect(() => {
    if (!target) return;
    let seen: HTMLElement | null = null;
    const look = () => {
      const el = typeof target === 'string' ? find(target) : target();
      // What a step points at may be in the side panel that is open itself.
      if (!el || (find(COVERS) && !el.closest(OVER_COVERS))) {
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
  }, [target]);
  return box;
}

/**
 * The outline around what is pointed at, and the card beside it; with nothing
 * to point at, the card alone at the foot of the page.
 */
export function GuideCard({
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
  box: Box | null;
  progress: string;
  title: string;
  body: ReactNode;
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
  const { left, top, width, height } = box ?? { left: 0, top: 0, width: 0, height: 0 };
  const alone = box === null;
  useLayoutEffect(() => {
    if (!card.current || alone) return;
    setAt(
      placeCard(
        { left, top, width, height },
        { width: card.current.offsetWidth, height: card.current.offsetHeight },
        { width: window.innerWidth, height: window.innerHeight },
      ),
    );
  }, [alone, left, top, width, height]);

  return (
    <div data-slot="onboarding-guide">
      {/* The rest of the page dimmed; every press goes through it. */}
      {!alone && (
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
      )}
      <div
        ref={card}
        role="dialog"
        aria-label={title}
        className={cn(
          'fixed z-[61] w-80 max-w-[calc(100vw-1.5rem)] rounded-xl border bg-card p-4 text-sm text-card-foreground shadow-xl',
          alone && 'inset-x-0 bottom-4 mx-auto',
        )}
        style={alone ? undefined : (at ?? { left: 0, top: 0, visibility: 'hidden' })}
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
        <div className="mt-1 text-muted-foreground">{body}</div>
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
