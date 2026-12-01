import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '../../../messages/en.json';
import { FAKE_EXTENSION_ID, FAKE_PROVIDED_MESSAGES } from '@/lib/extensions/testing/fake-extension';
import { OpportunityRowMenu } from '@/components/content/opportunity-row-menu';
import { ExtensionsProvider } from './extension-slot';

/**
 * A slot in its place: with an extension listed (this file's registry) and
 * on, the Opportunities row menu shows what it adds; with it off, the menu
 * is as it was.
 */

vi.mock('@/extensions', async () => ({
  default: (await import('@/lib/extensions/testing/fake-extension')).fakeRegistry,
}));
vi.mock('@/i18n/navigation', () => ({
  Link: ({ href, children, ...rest }: { href: string; children?: React.ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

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
  document.body.replaceChildren();
});

async function openMenu(ids: string[]) {
  await act(async () =>
    root.render(
      <NextIntlClientProvider locale="en" messages={messages}>
        <ExtensionsProvider ids={ids} messages={ids.length ? FAKE_PROVIDED_MESSAGES : {}}>
          <OpportunityRowMenu
            title="Office coffee page"
            extension={{
              brandId: 'b1',
              opportunityId: 'o1',
              title: 'Office coffee page',
              type: 'owned',
              status: 'new',
              promptId: 'p1',
              topicName: null,
            }}
            editor={{ draftId: null, canStart: true, onStart: () => {}, onOpenDraft: () => {} }}
            plan={null}
            workflow={null}
            pageHref="/dashboard/content/o1"
          />
        </ExtensionsProvider>
      </NextIntlClientProvider>,
    ),
  );
  const trigger = container.querySelector<HTMLButtonElement>(
    '[aria-label="Actions for Office coffee page"]',
  )!;
  await act(async () => {
    trigger.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }));
    trigger.click();
  });
}

describe('the Opportunities row menu slot', () => {
  it("shows an active extension's action", async () => {
    await openMenu([FAKE_EXTENSION_ID]);
    expect(document.querySelector('[data-testid="demo-item"]')?.textContent).toBe(
      'Demo item o1 b1 Office coffee page p1 -',
    );
  });

  it('shows nothing extra while the extension is off', async () => {
    await openMenu([]);
    expect(document.querySelector('[role="menu"]')).not.toBeNull();
    expect(document.querySelector('[data-testid="demo-item"]')).toBeNull();
  });
});
