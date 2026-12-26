import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { useElementHeight } from './use-element-height';

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

let observers: { callback: () => void; target?: Element; disconnected: boolean }[] = [];

class FakeObserver {
  entry: (typeof observers)[number];
  constructor(callback: () => void) {
    this.entry = { callback, disconnected: false };
    observers.push(this.entry);
  }
  observe(target: Element) {
    this.entry.target = target;
  }
  disconnect() {
    this.entry.disconnected = true;
  }
}

let boxHeight = 0;

function Probe() {
  const { ref, height } = useElementHeight();
  return (
    <div ref={ref} data-height={height}>
      Toolbar
    </div>
  );
}

describe('useElementHeight', () => {
  let container: HTMLDivElement;
  let root: Root;
  const original = globalThis.ResizeObserver;
  const originalRect = HTMLElement.prototype.getBoundingClientRect;
  beforeEach(() => {
    observers = [];
    boxHeight = 148.4;
    globalThis.ResizeObserver = FakeObserver as unknown as typeof ResizeObserver;
    HTMLElement.prototype.getBoundingClientRect = () => ({ height: boxHeight }) as DOMRect;
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });
  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    globalThis.ResizeObserver = original;
    HTMLElement.prototype.getBoundingClientRect = originalRect;
  });

  const shown = () => container.querySelector('[data-height]')!.getAttribute('data-height');

  it('measures the element once mounted, rounded to a pixel', () => {
    act(() => root.render(<Probe />));
    expect(shown()).toBe('148');
    expect(observers[0].target).toBe(container.firstElementChild);
  });

  it('follows the element as it resizes and stops when unmounted', () => {
    act(() => root.render(<Probe />));
    boxHeight = 196;
    act(() => observers[0].callback());
    expect(shown()).toBe('196');
    act(() => root.unmount());
    expect(observers[0].disconnected).toBe(true);
    root = createRoot(container);
  });

  it('stays 0 without ResizeObserver', () => {
    globalThis.ResizeObserver = undefined as unknown as typeof ResizeObserver;
    act(() => root.render(<Probe />));
    expect(shown()).toBe('0');
  });
});
