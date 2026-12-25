import { act, type AnchorHTMLAttributes } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '../../../messages/en.json';

/**
 * "Pick the e-mails you want" (#3817): a one-line card for someone who has
 * saved no e-mail choice, whose optional e-mails are all off, to Settings ›
 * Notifications; gone for good in this browser once dismissed or followed.
 */

vi.mock('@/i18n/navigation', () => ({
  Link: ({ href, ...rest }: AnchorHTMLAttributes<HTMLAnchorElement> & { href: string }) => (
    <a href={href} {...rest} />
  ),
}));

const { PickEmailsCard, PICK_EMAILS_HREF } = await import('./pick-emails-card');

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

let container: HTMLDivElement;
let root: Root;

async function render(show = true, userId = 'user-1') {
  await act(async () => {
    root.render(
      <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
        <PickEmailsCard userId={userId} show={show} />
      </NextIntlClientProvider>,
    );
  });
}

const card = () => container.querySelector('[data-slot="pick-emails-card"]');

beforeEach(() => {
  window.localStorage.clear();
  container = document.createElement('div');
  // jsdom can't navigate: the link's own click is what's tested.
  container.addEventListener('click', (event) => event.preventDefault());
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

describe('PickEmailsCard', () => {
  it('shows someone who never saved the line and the way to Settings › Notifications', async () => {
    await render();
    expect(card()?.textContent).toContain(messages.pickEmails.text);
    const link = container.querySelector('a');
    expect(link?.getAttribute('href')).toBe(PICK_EMAILS_HREF);
    expect(PICK_EMAILS_HREF).toBe('/dashboard/settings?tab=notifications');
  });

  it('shows nothing to someone who saved their choices', async () => {
    await render(false);
    expect(card()).toBeNull();
  });

  it('stays dismissed in this browser once its X is pressed', async () => {
    await render();
    const close = container.querySelector<HTMLButtonElement>(
      `button[aria-label="${messages.pickEmails.dismiss}"]`,
    );
    await act(async () => close!.click());
    expect(card()).toBeNull();
    await act(async () => root.unmount());
    root = createRoot(container);
    await render();
    expect(card()).toBeNull();
    // Another person in the same browser still sees it.
    await render(true, 'user-2');
    expect(card()).not.toBeNull();
  });

  it('goes away once its link is followed', async () => {
    await render();
    await act(async () => container.querySelector('a')!.click());
    expect(card()).toBeNull();
  });
});
