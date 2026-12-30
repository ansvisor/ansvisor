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

/** Everything around it dimmed. */
const DIMMED = 'shadow-[0_0_0_200vmax_rgb(0_0_0/0.45)]';

/** How often what is pointed at is brought back on screen: a page still loading jumps to its top. */
const BRING_BACK = 12;
/** What a person scrolls with. */
const MOVES = ['wheel', 'touchmove', 'keydown', 'pointerdown'] as const;

/** The part of the window it can show in: what scrolls or clips around it, a wide table say, cut off. */
function roomOf(el: HTMLElement) {
  const room = { left: 0, top: 0, right: window.innerWidth, bottom: window.innerHeight };
  for (let at: HTMLElement | null = el; at; at = at.parentElement) {
    const style = getComputedStyle(at);
    if (at !== el && /auto|scroll|hidden|clip/.test(`${style.overflowX} ${style.overflowY}`)) {
      const { left, top, right, bottom } = at.getBoundingClientRect();
      room.left = Math.max(room.left, left);
      room.top = Math.max(room.top, top);
      room.right = Math.min(room.right, right);
      room.bottom = Math.min(room.bottom, bottom);
    }
    // Over the page: nothing around it cuts it.
    if (style.position === 'fixed') break;
  }
  return room;
}

/** None of it can be seen. */
function isOff(el: HTMLElement) {
  const room = roomOf(el);
  const { left, top, right, bottom } = el.getBoundingClientRect();
  return top >= room.bottom || bottom <= room.top || left >= room.right || right <= room.left;
}

/** Brings it on screen, down the page and across a wide table, with room around it for the card. */
function bring(el: HTMLElement) {
  const room = roomOf(el);
  const { left, top, right, bottom, width, height } = el.getBoundingClientRect();
  const down = top < room.top || bottom > room.bottom;
  const across = left < room.left || right > room.right;
  if (!down && !across) return;
  el.scrollIntoView?.({
    block: !down ? 'nearest' : height > window.innerHeight * 0.6 ? 'start' : 'center',
    inline: !across || width > room.right - room.left ? 'nearest' : 'center',
  });
}

/** An open window's or side panel's cover over the page. */
const COVERS = '[data-slot="dialog-overlay"], [data-slot="sheet-overlay"]';

/** What is over such a cover: the window itself, and a menu or a list opened from it. */
const OVER_COVERS =
  '[role="dialog"], [role="alertdialog"], [role="menu"], [role="listbox"], [data-base-ui-portal]';

/** A menu, a list or a small window opened from a button: what is pressed next is in it. */
const POPUPS = [
  'popover-content',
  'dropdown-menu-content',
  'dropdown-menu-sub-content',
  'select-content',
  'combobox-content',
]
  .map((slot) => `[data-slot="${slot}"]`)
  .join(', ');

/** The first one on screen: a phone's and a desktop's copy can both be on the page. */
export function find(selector: string): HTMLElement | null {
  return (
    [...document.querySelectorAll<HTMLElement>(selector)].find((el) => {
      const { width, height } = el.getBoundingClientRect();
      return width > 0 && height > 0;
    }) ?? null
  );
}

/** Whether a window, a side panel or an open menu is over the page. */
export const isCovered = () => find(COVERS) !== null || find(POPUPS) !== null;

/** Whether something is open over it that it isn't in: dimmed too, that would look dead. */
function isUnder(el: HTMLElement) {
  const popup = find(POPUPS);
  if (popup && !popup.contains(el)) return true;
  return find(COVERS) !== null && el.closest(OVER_COVERS) === null;
}

/** Whether what a card would point at is on screen, and not under a window. */
export function canLight(selector: string): boolean {
  const el = find(selector);
  return el !== null && !isUnder(el);
}

/** Its place, and the whole window or side panel it is in: all of that stays lit. */
export interface LitBox extends Box {
  around?: Box;
}

const boxOf = (el: HTMLElement): Box => {
  const { left, top, width, height } = el.getBoundingClientRect();
  return { left, top, width, height };
};
const same = (a: Box | undefined, b: Box | undefined) =>
  a === b ||
  (!!a &&
    !!b &&
    a.left === b.left &&
    a.top === b.top &&
    a.width === b.width &&
    a.height === b.height);

/**
 * Its place in the window, followed as the page moves; null while it isn't
 * there or a window is over it. `target` is a selector, or what finds it: the
 * same function while it points at the same thing.
 */
export function useTargetBox(target: string | (() => HTMLElement | null) | null): LitBox | null {
  const [box, setBox] = useState<LitBox | null>(null);
  useEffect(() => {
    if (!target) return;
    let seen: HTMLElement | null = null;
    let tries = BRING_BACK;
    // Someone who scrolls themselves is left where they go.
    const theirs = () => void (tries = 0);
    const look = () => {
      const el = typeof target === 'string' ? find(target) : target();
      // What a step points at may be in the side panel that is open itself.
      if (!el || isUnder(el)) {
        seen = null;
        setBox(null);
        return;
      }
      if (el !== seen) {
        seen = el;
        tries = BRING_BACK;
        bring(el);
      }
      if (tries > 0 && isOff(el)) {
        tries -= 1;
        bring(el);
      }
      const around = el.closest<HTMLElement>('[role="dialog"]');
      const next: LitBox = {
        ...boxOf(el),
        around: around && around !== el ? boxOf(around) : undefined,
      };
      setBox((was) => (was && same(was, next) && same(was.around, next.around) ? was : next));
    };
    const first = requestAnimationFrame(look);
    const timer = setInterval(look, LOOK_MS);
    window.addEventListener('scroll', look, true);
    window.addEventListener('resize', look);
    for (const move of MOVES) window.addEventListener(move, theirs, { passive: true });
    return () => {
      cancelAnimationFrame(first);
      clearInterval(timer);
      window.removeEventListener('scroll', look, true);
      window.removeEventListener('resize', look);
      for (const move of MOVES) window.removeEventListener(move, theirs);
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
  other,
  next,
  nextOff = false,
  onNext,
  beside = false,
  wide = false,
}: {
  box: LitBox | null;
  progress: string;
  title: string;
  body: ReactNode;
  skip: string;
  onSkip: () => void;
  back: string | null;
  onBack: () => void;
  /** A quieter way on, before Next. */
  other?: { label: string; onClick: () => void };
  /** Null when what it points at is pressed instead. */
  next: string | null;
  /** Next waits for what it points at to be filled in. */
  nextOff?: boolean;
  onNext: () => void;
  /** Next to what it points at (the left menu) rather than under it. */
  beside?: boolean;
  /** Room for a list in it. */
  wide?: boolean;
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
        beside,
      ),
    );
  }, [alone, left, top, width, height, beside]);

  return (
    <div data-slot="onboarding-guide">
      {/* The rest of the page dimmed; every press goes through it. In a window
          the whole window stays lit: dimmed, its buttons looked switched off
          (owner, 29 Dec 2026). */}
      {box?.around && (
        <div
          aria-hidden
          data-slot="guide-around"
          className={cn('pointer-events-none fixed z-[60] rounded-xl', DIMMED)}
          style={box.around}
        />
      )}
      {!alone && (
        <div
          aria-hidden
          className={cn(
            'pointer-events-none fixed z-[60] rounded-xl ring-3 ring-amber-400 dark:ring-amber-300',
            !box.around && DIMMED,
          )}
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
          'fixed z-[61] max-h-[calc(100dvh-1.5rem)] max-w-[calc(100vw-1.5rem)] overflow-y-auto rounded-xl border bg-card p-4 text-sm text-card-foreground shadow-xl',
          wide ? 'w-96' : 'w-80',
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
        {(back || other || next) && (
          <div className="mt-3 flex items-center justify-between gap-2">
            {back ? (
              <Button size="sm" variant="ghost" className="-ms-2" onClick={onBack}>
                {back}
              </Button>
            ) : (
              <span />
            )}
            <div className="flex flex-wrap justify-end gap-2">
              {other && (
                <Button size="sm" variant="secondary" onClick={other.onClick}>
                  {other.label}
                </Button>
              )}
              {next && (
                <Button size="sm" onClick={onNext} disabled={nextOff}>
                  {next}
                  <ArrowRight className="rtl:rotate-180" data-icon="inline-end" />
                </Button>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
