import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { KeptPlace } from './kept-place';

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

/** A part of Today keeps the place it had on the last visit while it reads. */

let container: HTMLDivElement;
let root: Root;
let height = 0;

beforeEach(() => {
  localStorage.clear();
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(
    () => ({ height }) as DOMRect,
  );
  container = document.createElement('div');
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  vi.restoreAllMocks();
});

const draw = (reading: boolean, content: string | null, brandId = 'b1') =>
  act(() =>
    root.render(
      <KeptPlace key={brandId} brandId={brandId} place="lines" reading={reading}>
        {content}
      </KeptPlace>,
    ),
  );
const place = () => container.querySelector<HTMLElement>('[data-today-place="lines"]')!;
const visitAgain = () => {
  act(() => root.unmount());
  root = createRoot(container);
};

describe('KeptPlace', () => {
  it('holds no place on a first visit, then the last height until the part has read', () => {
    draw(true, null);
    expect(place().style.minHeight).toBe('');
    height = 260;
    draw(false, 'Yesterday AI brought 3 orders');

    visitAgain();
    draw(true, null);
    expect(place().style.minHeight).toBe('260px');
    draw(false, 'Yesterday AI brought 3 orders');
    expect(place().style.minHeight).toBe('');
  });

  it('holds none for a part that showed nothing last time, nor for another brand', () => {
    height = 260;
    draw(false, 'shown');
    visitAgain();
    draw(true, null, 'b2');
    expect(place().style.minHeight).toBe('');

    visitAgain();
    height = 0;
    draw(false, null);
    visitAgain();
    draw(true, null);
    expect(place().style.minHeight).toBe('');
  });

  it('reads on without storage, or with something else in it', () => {
    localStorage.setItem('ansvisor.today.places.b1', 'not json');
    draw(true, null);
    expect(place().style.minHeight).toBe('');
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    visitAgain();
    draw(false, 'shown');
    expect(place().textContent).toBe('shown');
  });
});
