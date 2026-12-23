import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useBrandShine } from './use-brand-shine';

/**
 * The light across the person's own brand (owner, 2026-12-14): once when the
 * brand first shows at a place in a session, then each time the pointer
 * comes onto it.
 */

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

function Brand({ place, enabled, intro }: { place: string; enabled?: boolean; intro?: boolean }) {
  const shine = useBrandShine(place, enabled, intro);
  return (
    <div data-brand className="brand-shine" {...shine}>
      <span data-inner />
    </div>
  );
}

let container: HTMLDivElement;
let root: Root;

async function render(place = 'sidebar', enabled?: boolean, intro?: boolean) {
  await act(async () =>
    root.render(<Brand key={place} place={place} enabled={enabled} intro={intro} />),
  );
}
const brand = () => container.querySelector<HTMLElement>('[data-brand]')!;
const light = () => brand().getAttribute('data-brand-shine');
async function wait(ms: number) {
  await act(async () => vi.advanceTimersByTime(ms));
}
async function pointerOn() {
  await act(async () =>
    brand().dispatchEvent(new MouseEvent('pointerover', { bubbles: true, relatedTarget: null })),
  );
}
async function animationEnds(name: string, on: Element = brand()) {
  const event = Object.assign(new Event('animationend', { bubbles: true }), {
    animationName: name,
  });
  await act(async () => on.dispatchEvent(event));
}

beforeEach(() => {
  vi.useFakeTimers();
  sessionStorage.clear();
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.useRealTimers();
});

describe('useBrandShine', () => {
  it('crosses your brand once it has shown for a moment, and stops when the light ends', async () => {
    await render();
    expect(light()).toBeNull();
    await wait(399);
    expect(light()).toBeNull();
    await wait(1);
    expect(light()).toBe('play');
    await animationEnds('brand-shine');
    expect(light()).toBeNull();
  });

  it('plays only for the pointer when the first light is off (a button)', async () => {
    await render('button', true, false);
    await wait(2000);
    expect(light()).toBeNull();
    expect(sessionStorage.getItem('aeo:brand-shine-seen:button')).toBeNull();
    await pointerOn();
    expect(light()).toBe('play');
  });

  it('plays that first light once a session for each place', async () => {
    await render('sidebar');
    await wait(400);
    await animationEnds('brand-shine');
    act(() => root.unmount());
    root = createRoot(container);

    await render('sidebar');
    await wait(2000);
    expect(light()).toBeNull();

    await render('leaderboard');
    await wait(400);
    expect(light()).toBe('play');
  });

  it("doesn't use the first light up on a page left before it played", async () => {
    await render();
    await wait(100);
    act(() => root.unmount());
    root = createRoot(container);

    await render();
    await wait(400);
    expect(light()).toBe('play');
  });

  it('plays again each time the pointer comes onto your brand', async () => {
    sessionStorage.setItem('aeo:brand-shine-seen:sidebar', '1');
    await render();
    await wait(1000);
    expect(light()).toBeNull();

    await pointerOn();
    expect(light()).toBe('play');
    await animationEnds('brand-shine');
    expect(light()).toBeNull();
    await pointerOn();
    expect(light()).toBe('play');
  });

  it('keeps the light going when another animation inside ends', async () => {
    await render();
    await wait(400);
    await animationEnds('spin', container.querySelector('[data-inner]')!);
    expect(light()).toBe('play');
  });

  it('waits for the brand: nothing plays or is counted before it is there', async () => {
    await render('sidebar', false);
    await wait(1000);
    await pointerOn();
    expect(light()).toBeNull();
    expect(sessionStorage.getItem('aeo:brand-shine-seen:sidebar')).toBeNull();

    await render('sidebar', true);
    await wait(400);
    expect(light()).toBe('play');
  });
});
