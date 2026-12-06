import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '../../../messages/en.json';
import { NEXT_COOKIE } from '@/lib/auth-next';

/**
 * Google and GitHub on sign-up and log-in (the approved mockup, 2026-11-30):
 * named for the page, Google first, side by side from sm and stacked on a
 * phone, Google's G in the text colour. The way back (`next`) still rides in
 * a short-lived cookie to /auth/callback.
 */

const auth = vi.hoisted(() => ({
  signInWithOAuth: vi.fn(async (input: unknown): Promise<{ error: Error | null }> => {
    void input;
    return { error: null };
  }),
}));
vi.mock('@/lib/supabase/client', () => ({ createClient: () => ({ auth }) }));

const { OAuthButtons } = await import('./oauth-buttons');

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  auth.signInWithOAuth.mockClear();
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  document.cookie = `${NEXT_COOKIE}=; Path=/; Max-Age=0`;
});

function render(props: Parameters<typeof OAuthButtons>[0]) {
  act(() =>
    root.render(
      <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
        <OAuthButtons {...props} />
      </NextIntlClientProvider>,
    ),
  );
}

const buttons = () => [...container.querySelectorAll<HTMLButtonElement>('button')];

describe('OAuthButtons', () => {
  it('says Sign up with … on sign-up and Log in with … on log-in, Google first', () => {
    render({ intent: 'signUp' });
    expect(buttons().map((b) => b.textContent)).toEqual([
      'Sign up with Google',
      'Sign up with GitHub',
    ]);
    render({ intent: 'logIn' });
    expect(buttons().map((b) => b.textContent)).toEqual([
      'Log in with Google',
      'Log in with GitHub',
    ]);
  });

  it('sits side by side from sm, stacked on a phone', () => {
    render({ intent: 'signUp' });
    const grid = container.querySelector('div')!.getAttribute('class')!.split(' ');
    expect(grid).toContain('grid');
    expect(grid).toContain('sm:grid-cols-2');
    expect(grid).not.toContain('grid-cols-2');
  });

  it("draws Google's G in one colour, the button's text colour", () => {
    render({ intent: 'signUp' });
    const g = buttons()[0].querySelector('svg')!;
    expect(g.getAttribute('fill')).toBe('currentColor');
    expect(g.querySelectorAll('[fill]')).toHaveLength(0);
    expect(g.getAttribute('aria-hidden')).toBe('true');
  });

  it('keeps the way back in a cookie for the callback, and sends the person to the provider', async () => {
    render({ intent: 'logIn', next: '/en/dashboard/chat' });
    await act(async () => buttons()[0].click());
    expect(document.cookie).toContain(`${NEXT_COOKIE}=${encodeURIComponent('/en/dashboard/chat')}`);
    expect(auth.signInWithOAuth).toHaveBeenCalledWith({
      provider: 'google',
      options: { redirectTo: `${window.location.origin}/auth/callback` },
    });
    // Both wait while the provider opens.
    expect(buttons().every((b) => b.disabled)).toBe(true);
  });

  it('clears an old way back when there is none, and frees the buttons if the provider fails', async () => {
    document.cookie = `${NEXT_COOKIE}=%2Fold; Path=/`;
    auth.signInWithOAuth.mockResolvedValueOnce({ error: new Error('down') });
    render({ intent: 'signUp' });
    await act(async () => buttons()[1].click());
    expect(document.cookie).not.toContain(NEXT_COOKIE);
    expect(auth.signInWithOAuth).toHaveBeenCalledWith(
      expect.objectContaining({ provider: 'github' }),
    );
    expect(buttons().every((b) => !b.disabled)).toBe(true);
  });
});
