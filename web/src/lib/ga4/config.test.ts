// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  adClickCookieValue,
  adClickFromCookie,
  adClickProperties,
  ga4InitScript,
  ga4MeasurementId,
  gaClientIdFromCookie,
  adClickCookieIn,
  keptAdClick,
  parseAdClick,
  parseLandingAdClick,
} from './config';

afterEach(() => vi.unstubAllEnvs());

describe('ga4MeasurementId', () => {
  it('is on only on the cloud with a well-formed id', () => {
    vi.stubEnv('NEXT_PUBLIC_IS_CLOUD', 'true');
    vi.stubEnv('NEXT_PUBLIC_GA4_MEASUREMENT_ID', 'G-8W0NRSLW79');
    expect(ga4MeasurementId()).toBe('G-8W0NRSLW79');
    vi.stubEnv('NEXT_PUBLIC_GA4_MEASUREMENT_ID', "G-1');alert(1);//");
    expect(ga4MeasurementId()).toBeNull();
    vi.stubEnv('NEXT_PUBLIC_GA4_MEASUREMENT_ID', '');
    expect(ga4MeasurementId()).toBeNull();
  });

  it('is off on a self-hosted install, id or not', () => {
    vi.stubEnv('NEXT_PUBLIC_IS_CLOUD', 'false');
    vi.stubEnv('NEXT_PUBLIC_GA4_MEASUREMENT_ID', 'G-8W0NRSLW79');
    expect(ga4MeasurementId()).toBeNull();
  });
});

describe('ga4InitScript', () => {
  it('sets denied defaults for the listed regions before granted ones, then the config', () => {
    const js = ga4InitScript('G-8W0NRSLW79');
    const denied = js.indexOf('"denied"');
    const granted = js.indexOf('"granted"');
    const config = js.indexOf("gtag('config'");
    expect(denied).toBeGreaterThan(-1);
    expect(denied).toBeLessThan(granted);
    expect(granted).toBeLessThan(config);
    for (const region of ['DE', 'FR', 'GB', 'CH', 'IS', 'LI', 'NO']) {
      expect(js).toContain(`"${region}"`);
    }
    expect(js).toContain(`gtag('config',"G-8W0NRSLW79",{cookie_domain:'auto'})`);
  });
});

describe('the ad click', () => {
  const query = (q: string) => {
    const params = new URLSearchParams(q);
    return (name: string) => params.get(name);
  };

  it('keeps the values that pass their rule and drops the rest', () => {
    expect(
      parseAdClick(
        query(
          'ft_gclid=Cj0KCQ_abc-123&ft_src=google&ft_med=cpc&ft_cmp=brand%20search&ft_lp=/pricing',
        ),
      ),
    ).toEqual({
      gclid: 'Cj0KCQ_abc-123',
      src: 'google',
      med: 'cpc',
      cmp: 'brand search',
      lp: '/pricing',
    });
    expect(
      parseAdClick(query('ft_gclid=<script>&ft_src=google&ft_lp=https://evil.example')),
    ).toEqual({ src: 'google' });
    expect(parseAdClick(query(`ft_gclid=${'a'.repeat(201)}`))).toBeNull();
    expect(parseAdClick(query('utm_source=google'))).toBeNull();
  });

  it('goes through the cookie and back, checked again', () => {
    const click = { gclid: 'abc', src: 'google', lp: '/' };
    expect(adClickFromCookie(adClickCookieValue(click))).toEqual(click);
    expect(adClickFromCookie('ft_gclid=%3Cb%3E')).toBeNull();
    expect(adClickFromCookie(undefined)).toBeNull();
  });

  it("on an app page: www's ft_*, else an ad's gclid and utm_* with the app page as landing", () => {
    // www's link: as before.
    expect(
      parseLandingAdClick(query('ft_src=google&ft_med=cpc&ft_lp=/pricing'), '/sign-up'),
    ).toEqual({ src: 'google', med: 'cpc', lp: '/pricing' });
    // An ad straight to the app: its click id, Google / cpc unless utm_* says otherwise.
    expect(parseLandingAdClick(query('gclid=Cj0_abc'), '/sign-in')).toEqual({
      gclid: 'Cj0_abc',
      src: 'google',
      med: 'cpc',
      lp: '/sign-in',
    });
    expect(
      parseLandingAdClick(
        query('wbraid=w-1&utm_source=bing&utm_medium=paid&utm_campaign=brand'),
        '/sign-up',
      ),
    ).toEqual({ gclid: 'w-1', src: 'bing', med: 'paid', cmp: 'brand', lp: '/sign-up' });
    expect(parseLandingAdClick(query('utm_source=newsletter'), '/sign-up')).toEqual({
      src: 'newsletter',
      lp: '/sign-up',
    });
    // Both: ft_* win value by value, the ad fills the rest.
    expect(parseLandingAdClick(query('ft_src=google&ft_lp=/&gclid=g-2'), '/sign-up')).toEqual({
      gclid: 'g-2',
      src: 'google',
      med: 'cpc',
      lp: '/',
    });
    // The same rules: a bad value is dropped, and nothing at all is null.
    expect(parseLandingAdClick(query('gclid=<script>'), '/sign-up')).toBeNull();
    expect(parseLandingAdClick(query('next=/dashboard'), '/sign-in')).toBeNull();
  });

  it('never lets a click without a click id replace one with it', () => {
    const ad = { gclid: 'g-1', src: 'google', med: 'cpc' };
    const plain = { src: 'direct', med: 'none' };
    expect(keptAdClick(ad, plain)).toBe(ad);
    expect(keptAdClick(plain, ad)).toBe(ad);
    expect(keptAdClick(null, plain)).toBe(plain);
    const later = { gclid: 'g-2', src: 'google' };
    expect(keptAdClick(ad, later)).toBe(later);
  });

  it('finds its cookie in document.cookie', () => {
    expect(adClickCookieIn('_ga=GA1.1.1.2; ans_ad_click=ft_gclid%3Dabc%26ft_src%3Dgoogle')).toBe(
      'ft_gclid=abc&ft_src=google',
    );
    expect(adClickCookieIn('_ga=GA1.1.1.2')).toBeNull();
    expect(adClickCookieIn('')).toBeNull();
  });

  it('becomes PostHog properties named as www names them', () => {
    expect(adClickProperties({ gclid: 'abc', cmp: 'x' })).toEqual({ ft_gclid: 'abc', ft_cmp: 'x' });
    expect(adClickProperties(null)).toEqual({});
  });
});

describe('gaClientIdFromCookie', () => {
  it('reads the client id from a _ga value', () => {
    expect(gaClientIdFromCookie('GA1.1.1234567890.1733650000')).toBe('1234567890.1733650000');
    expect(gaClientIdFromCookie('GA1.2.1.2')).toBe('1.2');
    expect(gaClientIdFromCookie('GS1.1.abc')).toBeNull();
    expect(gaClientIdFromCookie(undefined)).toBeNull();
  });
});
