// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { SourceAddress } from './source-address';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe('SourceAddress', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
  });

  it('shows the address without its protocol and opens it whole in a new tab', async () => {
    const url = 'https://www.example.com/blog/how-to-choose?ref=1';
    await act(async () => root.render(<SourceAddress url={url} />));
    const link = container.querySelector('a')!;
    expect(link.textContent).toBe('example.com/blog/how-to-choose?ref=1');
    expect(link.getAttribute('href')).toBe(url);
    expect(link.title).toBe(url);
    expect(link.target).toBe('_blank');
    expect(link.rel).toContain('noopener');
  });

  it("doesn't press the row it sits in", async () => {
    const onRow = vi.fn();
    await act(async () =>
      root.render(
        <div onClick={onRow}>
          <SourceAddress url="https://example.com/" />
        </div>,
      ),
    );
    const link = container.querySelector('a')!;
    expect(link.textContent).toBe('example.com');
    link.addEventListener('click', (event) => event.preventDefault());
    await act(async () => link.click());
    expect(onRow).not.toHaveBeenCalled();
  });
});
