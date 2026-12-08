// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  adClickCookieValue,
  adClickFromCookie,
  adClickProperties,
  ga4InitScript,
  ga4MeasurementId,
  gaClientIdFromCookie,
  parseAdClick,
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
