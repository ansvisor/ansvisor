import { isCloud } from '@/config/plans';

/**
 * Google Analytics 4 on the cloud app (app.ansvisor.com): the same property
 * as the marketing site, so an ad click on www joins the sign-up, the trial
 * and the first payment here (docs/analytics/ga4-conversions.md).
 *
 * Cloud only, and only with NEXT_PUBLIC_GA4_MEASUREMENT_ID set: without it
 * (every self-hosted install) no Google script loads and nothing is sent.
 * Only the account's id goes to Google, never an e-mail address or a name.
 *
 * Plain module (no 'use server'): the browser's script, the sign-up page,
 * the layouts, the server action and the Stripe webhook all read it.
 */

/** A GA4 measurement id: `G-` and letters or digits. */
const MEASUREMENT_ID_RE = /^G-[A-Z0-9]{4,20}$/;

/** The measurement id when GA4 is on here (the cloud, the id set and well formed), else null. */
export function ga4MeasurementId(): string | null {
  if (!isCloud()) return null;
  const id = process.env.NEXT_PUBLIC_GA4_MEASUREMENT_ID?.trim();
  return id && MEASUREMENT_ID_RE.test(id) ? id : null;
}

/**
 * Accounts made from this moment on are sent the browser events (sign_up,
 * trial_start): an older account is never sent them when it next signs in.
 */
export const GA4_EVENTS_SINCE = Date.parse('2026-12-09T00:00:00+03:00');

/**
 * Where consent defaults to denied until the person grants it: the EU and
 * EEA, the UK, Switzerland, Iceland, Liechtenstein and Norway. Everywhere
 * else it defaults to granted. Google's region codes (ISO 3166-1).
 */
export const CONSENT_DENIED_REGIONS = [
  'AT',
  'BE',
  'BG',
  'HR',
  'CY',
  'CZ',
  'DK',
  'EE',
  'FI',
  'FR',
  'DE',
  'GR',
  'HU',
  'IE',
  'IT',
  'LV',
  'LT',
  'LU',
  'MT',
  'NL',
  'PL',
  'PT',
  'RO',
  'SK',
  'SI',
  'ES',
  'SE',
  'GB',
  'CH',
  'IS',
  'LI',
  'NO',
] as const;

/**
 * The inline script that sets gtag up before gtag.js loads: consent
 * defaults, then the property with `cookie_domain: 'auto'`, so the `_ga`
 * cookie www set on .ansvisor.com is the same visitor here. `id` is a
 * checked measurement id (ga4MeasurementId).
 */
export function ga4InitScript(id: string): string {
  const consent = (value: 'denied' | 'granted') =>
    JSON.stringify({
      analytics_storage: value,
      ad_storage: value,
      ad_user_data: value,
      ad_personalization: value,
    });
  const denied = JSON.stringify({
    ...JSON.parse(consent('denied')),
    region: CONSENT_DENIED_REGIONS,
  });
  return [
    'window.dataLayer=window.dataLayer||[];',
    'function gtag(){window.dataLayer.push(arguments);}',
    'window.gtag=gtag;',
    `gtag('consent','default',${denied});`,
    `gtag('consent','default',${consent('granted')});`,
    "gtag('js',new Date());",
    `gtag('config',${JSON.stringify(id)},{cookie_domain:'auto'});`,
  ].join('');
}

// ---------------------------------------------------------------------------
// The ad click www hands over (ft_* on the sign-up link)
// ---------------------------------------------------------------------------

/**
 * What www adds to app.ansvisor.com/sign-up links for a visitor who came
 * from an ad: the click id, source, medium, campaign and landing page.
 */
export const AD_CLICK_PARAMS = {
  ft_gclid: 'gclid',
  ft_src: 'src',
  ft_med: 'med',
  ft_cmp: 'cmp',
  ft_lp: 'lp',
} as const;

export type AdClick = Partial<
  Record<(typeof AD_CLICK_PARAMS)[keyof typeof AD_CLICK_PARAMS], string>
>;

/** The cookie the sign-up page keeps the ad click in until the account's first page. */
export const AD_CLICK_COOKIE = 'ans_ad_click';

/** Thirty days: an e-mail confirmed later in the same browser still has it. */
export const AD_CLICK_COOKIE_MAX_AGE = 30 * 24 * 60 * 60;

/**
 * Each value's shape: a narrow character set and a length cap. A value that
 * doesn't fit is dropped, never cleaned up; none is ever shown as HTML.
 */
const AD_CLICK_RULES: Record<keyof typeof AD_CLICK_PARAMS, RegExp> = {
  ft_gclid: /^[A-Za-z0-9_-]{1,200}$/,
  ft_src: /^[A-Za-z0-9._~+-]{1,100}$/,
  ft_med: /^[A-Za-z0-9._~+-]{1,100}$/,
  ft_cmp: /^[A-Za-z0-9._~+ -]{1,150}$/,
  ft_lp: /^\/[A-Za-z0-9/._~-]{0,199}$/,
};

/**
 * The ad click from a sign-up URL's query (or a stored copy keyed the same
 * way): only the values that pass their rule, or null when none does.
 */
export function parseAdClick(get: (name: string) => string | null | undefined): AdClick | null {
  const click: AdClick = {};
  for (const [param, key] of Object.entries(AD_CLICK_PARAMS) as [
    keyof typeof AD_CLICK_PARAMS,
    (typeof AD_CLICK_PARAMS)[keyof typeof AD_CLICK_PARAMS],
  ][]) {
    const value = get(param);
    if (typeof value === 'string' && AD_CLICK_RULES[param].test(value)) click[key] = value;
  }
  return Object.keys(click).length ? click : null;
}

/**
 * The ad click on a page of the app itself (sign-up or sign-in): www's ft_*
 * when it put them on the link, else what an ad or a link straight to the
 * app carries, `gclid` (or `gbraid` / `wbraid`) and `utm_*`, with `landing`
 * (the app page) as its landing page. ft_* win value by value. Each value
 * passes the same rule as www's; null when none does.
 */
export function parseLandingAdClick(
  get: (name: string) => string | null | undefined,
  landing: string,
): AdClick | null {
  const handed = parseAdClick(get) ?? {};
  // The first click id that passes the rule: a bad one isn't a sign of an ad.
  const clickId =
    [get('gclid'), get('gbraid'), get('wbraid')].find(
      (value): value is string => typeof value === 'string' && AD_CLICK_RULES.ft_gclid.test(value),
    ) ?? null;
  const direct = parseAdClick((param) => {
    switch (param) {
      case 'ft_gclid':
        return clickId;
      case 'ft_src':
        return get('utm_source') || (clickId ? 'google' : null);
      case 'ft_med':
        return get('utm_medium') || (clickId ? 'cpc' : null);
      case 'ft_cmp':
        return get('utm_campaign');
      default:
        return null;
    }
  });
  if (!direct && !Object.keys(handed).length) return null;
  const click: AdClick = { ...direct, ...handed };
  if (direct && !click.lp) {
    const lp = parseAdClick((param) => (param === 'ft_lp' ? landing : null))?.lp;
    if (lp) click.lp = lp;
  }
  return click;
}

/**
 * Which ad click to keep: the one just read, unless the one kept already has
 * a click id and it has none (a later visit from a plain link never erases
 * the ad that brought the person).
 */
export function keptAdClick(kept: AdClick | null, incoming: AdClick): AdClick {
  return kept?.gclid && !incoming.gclid ? kept : incoming;
}

/** The ad click cookie's value in a `document.cookie` string, or null. */
export function adClickCookieIn(cookies: string): string | null {
  for (const part of cookies.split(';')) {
    const [name, ...rest] = part.trim().split('=');
    if (name !== AD_CLICK_COOKIE) continue;
    try {
      return decodeURIComponent(rest.join('='));
    } catch {
      return null;
    }
  }
  return null;
}

/** The ad click as the cookie keeps it: the URL's own query form. */
export function adClickCookieValue(click: AdClick): string {
  const params = new URLSearchParams();
  for (const [param, key] of Object.entries(AD_CLICK_PARAMS)) {
    const value = click[key];
    if (value) params.set(param, value);
  }
  return params.toString();
}

/** The ad click from the cookie's value, checked again: a cookie can be edited. */
export function adClickFromCookie(value: string | null | undefined): AdClick | null {
  if (!value || value.length > 1200) return null;
  try {
    const params = new URLSearchParams(value);
    return parseAdClick((name) => params.get(name));
  } catch {
    return null;
  }
}

/** The ad click as PostHog properties: ft_gclid, ft_src, … as www names them. */
export function adClickProperties(click: AdClick | null): Record<string, string> {
  if (!click) return {};
  const props: Record<string, string> = {};
  for (const [param, key] of Object.entries(AD_CLICK_PARAMS)) {
    const value = click[key];
    if (value) props[param] = value;
  }
  return props;
}

// ---------------------------------------------------------------------------
// The GA client id (the `_ga` cookie)
// ---------------------------------------------------------------------------

/** The cookie gtag keeps the visitor in: `GA1.1.<random>.<time>`. */
export const GA_COOKIE = '_ga';

/** The client id in a `_ga` cookie's value (`<random>.<time>`), or null. */
export function gaClientIdFromCookie(value: string | null | undefined): string | null {
  const match = /^GA\d\.\d\.(\d{1,20}\.\d{1,20})$/.exec(value ?? '');
  return match ? match[1] : null;
}

// ---------------------------------------------------------------------------
// What the account keeps (its app_metadata, written by the server only)
// ---------------------------------------------------------------------------

/** The GA client id at sign-up, for the server's purchase event. */
export const GA_CLIENT_ID_KEY = 'ga_client_id';
/** The ad click at sign-up. */
export const AD_CLICK_KEY = 'ad_click';
/**
 * The ad click an e-mail sign-up sends with the account (user_metadata, in
 * the cookie's query form), for a confirmation link opened in another
 * browser: the person can edit it, so it is checked again as the cookie is.
 */
export const SIGNUP_AD_CLICK_KEY = 'signup_ad_click';
/** When the browser's sign_up was handed out: once per account. */
export const GA4_SIGN_UP_KEY = 'ga4_sign_up_at';
/** When the browser's trial_start was handed out: once per account. */
export const GA4_TRIAL_START_KEY = 'ga4_trial_start_at';
