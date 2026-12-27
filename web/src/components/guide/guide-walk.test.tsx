import { NextIntlClientProvider } from 'next-intl';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import en from '../../../messages/en.json';

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

const push = vi.hoisted(() => vi.fn());
const state = vi.hoisted(() => ({ path: '/dashboard' }));
vi.mock('@/i18n/navigation', () => ({
  useRouter: () => ({ push }),
  usePathname: () => state.path,
}));

import { findAt, findNamed, setWalk, useWalk } from '@/lib/guide-walk';
import { GuideWalk } from './guide-walk';

function Host() {
  const place = useWalk();
  return place && <GuideWalk key={place.topic} place={place} />;
}

let container: HTMLDivElement;
let root: Root;
const card = () => document.querySelector<HTMLElement>('[data-guide-walk]');
const press = (name: string) =>
  act(() =>
    [...card()!.querySelectorAll('button')].find((b) => b.textContent?.trim() === name)!.click(),
  );
const wait = (ms: number) => act(() => vi.advanceTimersByTime(ms));

beforeEach(() => {
  vi.useFakeTimers();
  push.mockReset();
  state.path = '/dashboard';
  window.localStorage.clear();
  // jsdom lays nothing out: everything in the page has a size.
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue(
    new DOMRect(10, 10, 100, 30),
  );
  container = document.createElement('div');
  document.body.innerHTML = '<main><button id="page">Board</button></main>';
  document.body.appendChild(container);
  root = createRoot(container);
  act(() =>
    root.render(
      <NextIntlClientProvider locale="en" messages={en} timeZone="UTC">
        <Host />
      </NextIntlClientProvider>,
    ),
  );
});
afterEach(() => {
  act(() => setWalk(null));
  act(() => root.unmount());
  document.body.innerHTML = '';
  vi.restoreAllMocks();
  vi.useRealTimers();
});

it('lights the real button, goes on when it is pressed, and ends with the next topic', () => {
  act(() => setWalk({ topic: 'board', stop: 0 }));
  wait(1000);
  expect(card()?.textContent).toContain('Step 1 of 3');
  expect(card()?.textContent).toContain('Switch the view to Board.');
  act(() => document.getElementById('page')!.click());
  wait(1000);
  expect(card()?.textContent).toContain('Step 2 of 3');
  press('Next');
  wait(1000);
  press('Next');
  expect(card()?.textContent).toContain('Well done');
  expect(window.localStorage.getItem('ansvisor.guideDone')).toBe('board');
  press('Start');
  expect(push).toHaveBeenCalledWith('/dashboard/prompts/tracked');
  expect(window.sessionStorage.getItem('ansvisor.guideWalk')).toBe('search:0');
});

it('finds a title with a badge after it, and not the field a list keeps for forms', () => {
  const main = document.querySelector('main')!;
  main.innerHTML =
    '<div data-slot="card-title" id="title">Visibility score alerts<span>Admins</span></div>';
  expect(findNamed('Visibility score alerts')?.id).toBe('title');
  main.innerHTML = '<input id="hidden" /><input id="field" />';
  const hidden = document.getElementById('hidden')!;
  hidden.getBoundingClientRect = () => new DOMRect(0, 0, 1, 1);
  expect(findAt('input')?.id).toBe('field');
});

it('says when the button isn’t on the page, and claims nothing that was only skipped', () => {
  act(() => setWalk({ topic: 'planSee', stop: 1 }));
  wait(1000);
  expect(card()?.textContent).not.toContain("isn't on your page yet");
  wait(5000);
  expect(card()?.textContent).toContain("isn't on your page yet");
  press('Skip step');
  expect(card()).toBeNull();
  expect(window.localStorage.getItem('ansvisor.guideDone')).toBeNull();
});

it('brings what is lit back on screen when the page jumps, until the person scrolls', () => {
  const button = document.getElementById('page')!;
  let top = 1900;
  button.getBoundingClientRect = () => new DOMRect(10, top, 100, 30);
  const scroll = vi.fn(() => void (top = 400));
  button.scrollIntoView = scroll;
  act(() => setWalk({ topic: 'board', stop: 0 }));
  wait(1000);
  expect(scroll).toHaveBeenCalledTimes(1);
  // The page finishes loading and is at its top again.
  top = 1900;
  wait(300);
  expect(scroll).toHaveBeenCalledTimes(2);
  act(() => void window.dispatchEvent(new Event('wheel')));
  top = 1900;
  wait(1000);
  expect(scroll).toHaveBeenCalledTimes(2);
});

it('goes back to the clip', () => {
  act(() => setWalk({ topic: 'board', stop: 0 }));
  wait(1000);
  press('Watch again');
  expect(push).toHaveBeenCalledWith('/dashboard/guide?topic=board');
  expect(card()).toBeNull();
});

it('asks for a draft to be opened where the topic is done in one', () => {
  state.path = '/dashboard/content/library';
  document.querySelector('main')!.innerHTML =
    '<table><tbody><tr><td><a id="draft" href="#/dashboard/content/editor/1">A draft</a></td></tr></tbody></table><button>Rules</button>';
  act(() => setWalk({ topic: 'cOwnRules', stop: 0 }));
  wait(1000);
  expect(card()?.textContent).toContain('Open one of your drafts first.');
  act(() => document.getElementById('draft')!.click());
  // Opening it is not a step of the topic: the first one waits in the draft.
  expect(window.sessionStorage.getItem('ansvisor.guideWalk')).toBe('cOwnRules:0');
});
