import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '../../../../../../../messages/en.json';
import type { FirstRun } from '@/hooks/use-first-run';

vi.mock('@/i18n/navigation', () => ({
  Link: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

const { NoCardsYet } = await import('./_no-cards-yet');

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

/**
 * A Product Visibility view before the brand's first shopping card: never a
 * bare empty table, but what the view will show, where the answers are, and
 * "Add feed" while the brand has no catalog.
 */

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

const CATALOG = '/dashboard/settings/integrations?integration=product-catalog';
const run: FirstRun = {
  brandId: 'b1',
  queued: false,
  progress: { current: 16, total: 300 },
  left: { minutes: 6 },
};

function render(props: Partial<React.ComponentProps<typeof NoCardsYet>> = {}) {
  act(() =>
    root.render(
      <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
        <NoCardsYet
          view="shelf"
          firstRun={null}
          collecting={false}
          catalogMissing={false}
          canConnect
          {...props}
        />
      </NextIntlClientProvider>,
    ),
  );
  return container.textContent ?? '';
}

describe('NoCardsYet', () => {
  it('says what each view will show', () => {
    expect(render({ view: 'shelf' })).toContain('Your AI shelf will show here');
    expect(render({ view: 'categories' })).toContain('Your categories will show here');
    expect(render({ view: 'products' })).toContain(
      "The products AI shopping answers showed, or your catalog's products once your feed is added.",
    );
    expect(render({ view: 'readiness' })).toContain('Your readiness checklist will show here');
    expect(render({ view: 'competitors' })).toContain("Your competitors' products will show here");
  });

  it('shows the first run’s progress while it goes on', () => {
    const text = render({ firstRun: run, collecting: true });
    expect(text).toContain('Your first answers are arriving (16 of 300) · ~6 min.');
    expect(text).not.toContain('Answers are being collected');
    expect(text).not.toContain('No shopping cards yet');
  });

  it('says answers are being collected while this browser’s run goes on', () => {
    const text = render({ collecting: true });
    expect(text).toContain('Answers are being collected. Shopping cards show here as they arrive.');
    expect(container.querySelector('[role="status"]')).not.toBeNull();
  });

  it('says what brings shopping cards when no run goes on', () => {
    const text = render();
    expect(text).toContain('No shopping cards yet');
    expect(text).toContain('ChatGPT Shopping and Google AI Mode return shopping cards');
  });

  it('offers "Add feed" to Settings › Integrations › Product catalog without a catalog', () => {
    expect(render()).not.toContain('Add your product feed');
    const text = render({ catalogMissing: true });
    expect(text).toContain('Add your product feed');
    expect(text).toContain('Your prices, stock and product pages in AI answers.');
    const button = container.querySelector('[data-slot="add-feed"] a')!;
    expect(button.textContent).toBe('Add feed');
    expect(button.getAttribute('href')).toBe(CATALOG);
  });

  it('tells those who can’t add a feed who can, with no button', () => {
    const text = render({ catalogMissing: true, canConnect: false });
    expect(text).toContain('Admins and managers can add it in Settings › Integrations.');
    expect(container.querySelector('[data-slot="add-feed"] a')).toBeNull();
  });
});
