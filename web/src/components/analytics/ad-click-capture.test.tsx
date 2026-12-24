import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { AdClickCapture } from './ad-click-capture';

/**
 * The sign-up and sign-in pages keep the ad click in the ans_ad_click cookie
 * until the account's first page: www's ft_*, else an ad's gclid and utm_*,
 * and never a plain visit over an ad.
 */

let container: HTMLDivElement;
let root: Root;

/** The kept ad click as ft_* name → value, or undefined without the cookie. */
const kept = () => {
  const value = document.cookie
    .split('; ')
    .find((part) => part.startsWith('ans_ad_click='))
    ?.slice('ans_ad_click='.length);
  return value === undefined
    ? undefined
    : Object.fromEntries(new URLSearchParams(decodeURIComponent(value)));
};

function visit(url: string) {
  window.history.replaceState(null, '', url);
  act(() => root.render(<AdClickCapture />));
  act(() => root.unmount());
  root = createRoot(container);
}

beforeEach(() => {
  document.cookie = 'ans_ad_click=; Path=/; Max-Age=0';
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  document.cookie = 'ans_ad_click=; Path=/; Max-Age=0';
  window.history.replaceState(null, '', '/');
});

describe('AdClickCapture', () => {
  it("keeps www's ft_* from the sign-up link", () => {
    visit('/sign-up?ft_src=google&ft_med=cpc&ft_gclid=Cj0_abc&ft_lp=/pricing');
    expect(kept()).toEqual({
      ft_gclid: 'Cj0_abc',
      ft_src: 'google',
      ft_med: 'cpc',
      ft_lp: '/pricing',
    });
  });

  it('keeps an ad that lands straight on sign-in, with the page as landing', () => {
    visit('/sign-in?gclid=TEST123&utm_campaign=brand');
    expect(kept()).toEqual({
      ft_gclid: 'TEST123',
      ft_src: 'google',
      ft_med: 'cpc',
      ft_cmp: 'brand',
      ft_lp: '/sign-in',
    });
  });

  it('never replaces an ad click with a later plain visit, but takes a newer ad', () => {
    visit('/sign-up?gclid=TEST123');
    visit('/sign-in?ft_src=direct&ft_med=none');
    expect(kept()).toMatchObject({ ft_gclid: 'TEST123', ft_src: 'google' });
    visit('/sign-up?gclid=NEWER');
    expect(kept()).toMatchObject({ ft_gclid: 'NEWER' });
  });

  it('keeps nothing from a page without one', () => {
    visit('/sign-in?next=/dashboard');
    expect(kept()).toBeUndefined();
  });
});
