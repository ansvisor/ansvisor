import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { useStuck } from './use-stuck';

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

type Callback = (entries: Partial<IntersectionObserverEntry>[]) => void;
let observers: { callback: Callback; options?: IntersectionObserverInit; target?: Element }[] = [];

class FakeObserver {
  constructor(callback: Callback, options?: IntersectionObserverInit) {
    observers.push({ callback, options });
  }
  observe(target: Element) {
    observers[observers.length - 1].target = target;
  }
  disconnect() {}
}

function Probe() {
  const { markerRef, stuck } = useStuck();
  return (
    <div className="page-scroll" data-testid="scroller">
      <div ref={markerRef} />
      <header data-stuck={stuck || undefined}>Toolbar</header>
    </div>
  );
}

describe('useStuck', () => {
  let container: HTMLDivElement;
  let root: Root;
  const original = globalThis.IntersectionObserver;
  beforeEach(() => {
    observers = [];
    globalThis.IntersectionObserver = FakeObserver as unknown as typeof IntersectionObserver;
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });
  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    globalThis.IntersectionObserver = original;
  });

  const header = () => container.querySelector('header')!;
  const report = (entry: Partial<IntersectionObserverEntry>) =>
    act(() => observers[0].callback([entry]));

  it('watches the marker inside the page scroller', async () => {
    await act(async () => root.render(<Probe />));
    expect(observers).toHaveLength(1);
    expect(observers[0].options?.root).toBe(container.querySelector('.page-scroll'));
    expect(header().hasAttribute('data-stuck')).toBe(false);
  });

  it('is stuck once the marker has scrolled above the top, and not when below the fold', async () => {
    await act(async () => root.render(<Probe />));
    const rootBounds = { top: 0 } as DOMRectReadOnly;
    report({
      isIntersecting: false,
      boundingClientRect: { top: -20 } as DOMRectReadOnly,
      rootBounds,
    });
    expect(header().hasAttribute('data-stuck')).toBe(true);
    report({
      isIntersecting: true,
      boundingClientRect: { top: 40 } as DOMRectReadOnly,
      rootBounds,
    });
    expect(header().hasAttribute('data-stuck')).toBe(false);
    // Out of view below the fold is not stuck.
    report({
      isIntersecting: false,
      boundingClientRect: { top: 900 } as DOMRectReadOnly,
      rootBounds,
    });
    expect(header().hasAttribute('data-stuck')).toBe(false);
  });
});
