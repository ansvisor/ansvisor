import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '../../../messages/en.json';

(
  globalThis as typeof globalThis & {
    IS_REACT_ACT_ENVIRONMENT: boolean;
  }
).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock('next/image', () => ({
  default: ({ alt, src, className }: { alt: string; src: string; className?: string }) => (
    // eslint-disable-next-line @next/next/no-img-element -- a stand-in for next/image
    <img alt={alt} src={src} className={className} />
  ),
}));

const { AuthMark } = await import('./auth-mark');

/**
 * The logo square on sign-up and log-in (owner, 2026-12-16): the menu's brand
 * light crosses it, and it opens the website in a new tab.
 */
describe('AuthMark', () => {
  let host: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    sessionStorage.clear();
    vi.useFakeTimers();
    host = document.createElement('div');
    document.body.append(host);
    root = createRoot(host);
    act(() =>
      root.render(
        <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
          <AuthMark />
        </NextIntlClientProvider>,
      ),
    );
  });

  afterEach(() => {
    act(() => root.unmount());
    host.remove();
    vi.useRealTimers();
  });

  const mark = () => host.querySelector<HTMLAnchorElement>('[data-slot="auth-mark"]')!;

  it('opens www.ansvisor.com in a new tab, named for screen readers', () => {
    expect(mark().tagName).toBe('A');
    expect(mark().getAttribute('href')).toBe('https://www.ansvisor.com');
    expect(mark().getAttribute('target')).toBe('_blank');
    expect(mark().getAttribute('rel')).toBe('noopener noreferrer');
    expect(mark().getAttribute('aria-label')).toBe('Ansvisor website (opens in a new tab)');
  });

  it('carries the brand light over the logo, as the menu does', () => {
    const cls = mark().getAttribute('class')!;
    expect(cls).toMatch(/(^| )brand-shine( |$)/);
    expect(cls).toMatch(/(^| )brand-shine-over( |$)/);
    // The light stays inside the rounded square.
    expect(cls).toContain('overflow-hidden');
  });

  it('plays the light once a session, then each time the pointer comes onto it', () => {
    expect(mark().hasAttribute('data-brand-shine')).toBe(false);
    act(() => vi.advanceTimersByTime(400));
    expect(mark().getAttribute('data-brand-shine')).toBe('play');
    expect(sessionStorage.getItem('aeo:brand-shine-seen:auth')).toBe('1');

    const end = new Event('animationend', { bubbles: true });
    Object.assign(end, { animationName: 'brand-shine' });
    act(() => {
      mark().dispatchEvent(end);
    });
    expect(mark().hasAttribute('data-brand-shine')).toBe(false);

    act(() => {
      mark().dispatchEvent(new MouseEvent('pointerover', { bubbles: true, relatedTarget: null }));
    });
    expect(mark().getAttribute('data-brand-shine')).toBe('play');
  });
});
