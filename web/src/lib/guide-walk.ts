import { useSyncExternalStore } from 'react';

/**
 * "Do it together" (the owner, 27 Dec 2026): a Guide topic done on the real
 * page, one real button lit at a time (components/guide/guide-walk.tsx). Where
 * a person is in one is kept for the visit in this tab, and the topics they
 * went through to the end in their browser, for the ticks in the Guide.
 */

export interface WalkPlace {
  topic: string;
  /** Which of the topic's stops (lib/guide-walks.ts); past the last, the end. */
  stop: number;
}

const WALK_KEY = 'ansvisor.guideWalk';
const DONE_KEY = 'ansvisor.guideDone';
const listeners = new Set<() => void>();
/** What was set in this visit, for a browser that keeps nothing. */
const memory = new Map<string, string>();

function read(storage: 'sessionStorage' | 'localStorage', key: string): string {
  try {
    return window[storage].getItem(key) ?? memory.get(key) ?? '';
  } catch {
    return memory.get(key) ?? '';
  }
}

function write(storage: 'sessionStorage' | 'localStorage', key: string, value: string) {
  memory.set(key, value);
  try {
    if (value) window[storage].setItem(key, value);
    else window[storage].removeItem(key);
  } catch {
    // Private mode: kept for this visit.
  }
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

/** Starts a topic, goes to another of its stops, or with null ends it. */
export const setWalk = (place: WalkPlace | null) =>
  write('sessionStorage', WALK_KEY, place ? `${place.topic}:${place.stop}` : '');

/** The topic being done together, and where in it; null when none is. */
export function useWalk(): WalkPlace | null {
  const raw = useSyncExternalStore(
    subscribe,
    () => read('sessionStorage', WALK_KEY),
    () => '',
  );
  const [topic, stop] = raw.split(':');
  return topic && Number.isInteger(Number(stop)) ? { topic, stop: Number(stop) } : null;
}

export function markTopicDone(topic: string) {
  const done = read('localStorage', DONE_KEY).split(',').filter(Boolean);
  if (!done.includes(topic)) write('localStorage', DONE_KEY, [...done, topic].join(','));
}

/** The topics done to the end in this browser, joined with commas. */
export function useTopicsDone(): ReadonlySet<string> {
  const raw = useSyncExternalStore(
    subscribe,
    () => read('localStorage', DONE_KEY),
    () => '',
  );
  return new Set(raw.split(',').filter(Boolean));
}

const PRESSED =
  'button, a[href], [role="tab"], [role="button"], [role="menuitem"], [role="menuitemcheckbox"], [role="menuitemradio"], [role="option"], [role="radio"], [role="switch"], [role="checkbox"], [role="combobox"]';
const WINDOWS = '[role="dialog"], [role="alertdialog"]';
const POPUPS = '[role="menu"], [role="listbox"]';

const plain = (text: string | null | undefined) =>
  (text ?? '').replace(/\s+/g, ' ').trim().toLocaleLowerCase();

/** What an element says itself, without the parts inside it. */
const ownText = (el: Element) =>
  [...el.childNodes].map((node) => (node instanceof Text ? node.data : '')).join('');

/** Seen, and not the one-pixel field a checkbox or a list keeps for forms. */
function onScreen(el: Element): boolean {
  const { width, height } = el.getBoundingClientRect();
  return width > 1 && height > 1;
}

/** Where to look, nearest the person first: an open menu, the window on top, the bar of what is ticked, then the page. */
function places(): Element[] {
  const open = (selector: string) =>
    [...document.querySelectorAll(selector)]
      .filter((el) => onScreen(el) && !el.closest('[data-guide-walk]'))
      .reverse();
  const page = document.querySelector('main');
  return [
    ...open(POPUPS),
    ...open(WINDOWS),
    ...open('main [role="toolbar"]'),
    ...(page ? [page] : []),
  ];
}

/** The part of the screen a person presses, or the part itself. */
const pressable = (el: Element): HTMLElement => (el.closest(PRESSED) ?? el) as HTMLElement;

/** Whether a stop goes on when the part is pressed; otherwise the person presses Next. */
export const isPressed = (el: Element): boolean => el.matches(PRESSED);

/**
 * The part of the screen that carries this name, as the page shows it in the
 * reader's language: a button by its words or its label, else one that starts
 * with them ("Tags 3"), else a heading or any text that says just that.
 */
export function findNamed(name: string): HTMLElement | null {
  const wanted = plain(name);
  if (!wanted) return null;
  for (const place of places()) {
    const pressed = [...place.querySelectorAll<HTMLElement>(PRESSED)].filter(onScreen);
    const names = (el: HTMLElement) => [
      plain(el.getAttribute('aria-label')),
      plain(el.textContent),
      plain(el.title),
    ];
    const exact = pressed.find((el) => names(el).includes(wanted));
    if (exact) return exact;
    const starts = pressed.find((el) =>
      names(el).some(
        (text) =>
          text.startsWith(wanted) &&
          text.length <= wanted.length + 40 &&
          !/\p{L}/u.test(text.charAt(wanted.length)),
      ),
    );
    if (starts) return starts;
    const said = [
      ...place.querySelectorAll<HTMLElement>(
        'h1, h2, h3, h4, [data-slot="card-title"], th, dt, legend, label, p, span, div',
      ),
    ].find(
      (el) =>
        // A div that says it itself, not one around the part that does.
        (((el.tagName !== 'DIV' || el.childElementCount === 0) &&
          plain(el.textContent) === wanted) ||
          // A title with a badge or a count after it.
          plain(ownText(el)) === wanted) &&
        onScreen(el),
    );
    if (said) return pressable(said);
  }
  return null;
}

/** The first part on screen a selector finds, in the same order of places. */
export function findAt(selector: string): HTMLElement | null {
  for (const place of places()) {
    const el = [...place.querySelectorAll<HTMLElement>(selector)].find(onScreen);
    if (el) return el;
  }
  // Chat's side panel is beside the page.
  return [...document.querySelectorAll<HTMLElement>(selector)].find(onScreen) ?? null;
}
