import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import messages from '../../../../../../messages/en.json';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * The Prompts "…" menu's Connect data sources (owner, 30 Nov 2026): offered
 * only while Suggestions' data sources panel is hidden, so a closed panel
 * can always be brought back.
 */

vi.mock('@/i18n/navigation', () => ({
  Link: ({ href, children, ...props }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...props}>
      {children}
    </a>
  ),
}));
// The menu's dots read the brand's state; the tabs aren't under test here.
vi.mock('@/components/layout/tab-dots', () => ({
  TabDot: () => null,
  useTabDots: () => ({ dotOf: () => null, strongestOf: () => null }),
}));

const { PromptsMoreMenu } = await import('./_prompts-header');
const { showDataSources } = await import('./_data-sources-panel');

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  localStorage.clear();
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  document.body.innerHTML = '';
});

const render = (onShowSources: () => void) =>
  act(async () =>
    root.render(
      <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
        <PromptsMoreMenu onShowSources={onShowSources} />
      </NextIntlClientProvider>,
    ),
  );

describe('PromptsMoreMenu › Connect data sources', () => {
  it('has nothing to offer while the panel shows', async () => {
    await render(vi.fn());
    expect(container.querySelector('button')).toBeNull();
  });

  it('offers it while the panel is hidden, and brings the panel back', async () => {
    localStorage.setItem('aeo:suggestion-sources-dismissed', '1');
    const onShowSources = vi.fn(() => showDataSources());
    await render(onShowSources);
    const trigger = container.querySelector<HTMLButtonElement>('button[aria-label="More actions"]');
    expect(trigger).not.toBeNull();
    await act(async () => {
      trigger?.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }));
      trigger?.click();
    });
    const item = document.querySelector<HTMLElement>('[data-action="show-sources"]');
    expect(item?.textContent).toBe('Connect data sources');
    await act(async () => item?.click());
    expect(onShowSources).toHaveBeenCalledTimes(1);
    // Shown again: the menu has nothing left to offer.
    expect(container.querySelector('button')).toBeNull();
  });
});
