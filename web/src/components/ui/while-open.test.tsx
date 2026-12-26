import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { WhileOpen } from './while-open';

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

let container: HTMLDivElement;
let root: Root;
const render = (open: boolean) =>
  act(() =>
    root.render(
      <WhileOpen open={open}>
        <p>dialog</p>
      </WhileOpen>,
    ),
  );

beforeEach(() => {
  vi.useFakeTimers();
  container = document.createElement('div');
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  vi.useRealTimers();
});

it('mounts a dialog as it opens, and lets its closing animation end', () => {
  render(false);
  expect(container.textContent).toBe('');
  render(true);
  expect(container.textContent).toBe('dialog');
  render(false);
  expect(container.textContent).toBe('dialog');
  act(() => vi.advanceTimersByTime(400));
  expect(container.textContent).toBe('');
});

it('keeps one opened again while it closes', () => {
  render(true);
  render(false);
  act(() => vi.advanceTimersByTime(100));
  render(true);
  act(() => vi.advanceTimersByTime(400));
  expect(container.textContent).toBe('dialog');
});
