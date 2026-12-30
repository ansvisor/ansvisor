import { act, useEffect } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { useKeepInPlace } from './_keep-in-place';

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

let container: HTMLDivElement;
let root: Root;
let hold: (card: Element | null) => void;
let top = 0;

function Page({ loading }: { loading: boolean }) {
  const keep = useKeepInPlace(loading);
  useEffect(() => {
    hold = keep;
  }, [keep]);
  return (
    <div data-scroller style={{ overflowY: 'auto' }}>
      <div data-card />
    </div>
  );
}

const render = (loading: boolean) => act(() => root.render(<Page loading={loading} />));
const scroller = () => container.querySelector<HTMLElement>('[data-scroller]')!;
const card = () => container.querySelector<HTMLElement>('[data-card]')!;

beforeEach(() => {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  render(false);
  Object.defineProperty(scroller(), 'scrollHeight', { value: 5000 });
  Object.defineProperty(scroller(), 'clientHeight', { value: 800 });
  scroller().scrollTop = 1000;
  top = 200;
  card().getBoundingClientRect = () => ({ top }) as DOMRect;
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

describe('useKeepInPlace', () => {
  it('scrolls by what the card moved once the figures are in', () => {
    hold(card());
    render(true);
    top = 50;
    expect(scroller().scrollTop).toBe(1000);
    render(false);
    expect(scroller().scrollTop).toBe(850);
  });

  it('leaves the page where the person scrolled it meanwhile, and once only', () => {
    hold(card());
    render(true);
    scroller().scrollTop = 1200;
    top = 0;
    render(false);
    expect(scroller().scrollTop).toBe(1200);
    render(true);
    top = 90;
    render(false);
    expect(scroller().scrollTop).toBe(1200);
  });
});
