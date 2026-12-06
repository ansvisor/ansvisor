import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { TabSignal } from './tab-signal';

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  document.title = 'Action Center · Ansvisor';
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

describe('TabSignal', () => {
  it('shows the count in the tab’s title, and gives the title back when nothing waits', () => {
    act(() => root.render(<TabSignal count={2} />));
    expect(document.title).toBe('(2) Action Center · Ansvisor');
    act(() => root.render(<TabSignal count={0} />));
    expect(document.title).toBe('Action Center · Ansvisor');
  });

  it('takes the count off when it leaves the page', () => {
    act(() => root.render(<TabSignal count={1} />));
    act(() => root.unmount());
    expect(document.title).toBe('Action Center · Ansvisor');
    root = createRoot(container);
  });
});
