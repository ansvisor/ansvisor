import { runInNewContext } from 'vm';
import { describe, expect, it, vi } from 'vitest';
import {
  AI_SOURCES,
  AI_SOURCES_VERSION,
  classifyAiSource,
  classifyAiSurface,
  landingMedium,
} from './ai-sources.js';
import { buildTrackingScript } from './tracking-script.js';
import { eventRow } from './traffic-events.js';
import { SURVEY_ANSWERS, surveyCopy, surveyRow } from './traffic-survey.js';

/**
 * The tracking snippet (AT-004) counts what the AI source list counts, the
 * same way the Google Analytics sync does, and sends the source's key and the
 * list version. Run here in a stand-in browser.
 */

const SCRIPT = buildTrackingScript();

/**
 * Runs t.js on a page, then lets the page go on: `then` changes it after the
 * script ran (a single-page app setting its title), and pending timers run.
 * Returns the visit's beacon (or null), every beacon it sent, its timers and
 * a way to fire the page's events.
 */
function run({
  referrer = '',
  search = '',
  alreadyTracked = false,
  title = 'Menu · Acme Coffee',
  navigation,
  readyState = 'complete',
  then,
  runTimers = true,
} = {}) {
  const sent = [];
  const timers = [];
  const listeners = {};
  const on = (scope) => (type, fn) => (listeners[`${scope}:${type}`] ||= []).push(fn);
  const fire = (key) => (listeners[key] || []).forEach((fn) => fn());
  const window = alreadyTracked ? { __at: 1 } : {};
  window.addEventListener = on('window');
  const document = {
    title,
    referrer,
    readyState,
    visibilityState: 'visible',
    addEventListener: on('document'),
    currentScript: {
      src: 'https://api.ansvisor.test/t.js',
      getAttribute: (name) => (name === 'data-t' ? 'abcdef123' : null),
    },
  };
  const location = { href: `https://acme.example/menu${search}`, search };
  runInNewContext(SCRIPT, {
    window,
    // A browser without the navigation entry (older Safari) has none.
    ...(navigation === undefined
      ? {}
      : { performance: { getEntriesByType: () => (navigation ? [navigation] : []) } }),
    document,
    location,
    setTimeout: (fn, ms) => timers.push({ fn, ms }),
    navigator: {
      userAgent: 'Mozilla/5.0',
      language: 'en-US',
      sendBeacon: (url, blob) => sent.push({ url, blob }),
    },
    screen: { width: 1440, height: 900 },
    URL,
    URLSearchParams,
    Blob: class {
      constructor(parts) {
        this.text = parts.join('');
      }
    },
    JSON,
    Date,
    String,
  });
  then?.({ document, location });
  if (runTimers) for (const timer of timers) timer.fn();
  // Read when asked, so a beacon sent after a later event or timer counts.
  const parse = () => sent.map((b) => ({ url: b.url, ...JSON.parse(b.blob.text) }));
  return {
    get beacon() {
      return parse()[0] ?? null;
    },
    get beacons() {
      return parse();
    },
    timers,
    fire,
  };
}

/** The beacon a visit sent, or null. */
const visit = (options) => run(options).beacon;

describe('the tracking snippet', () => {
  it("sends the source's key and the list version to the brand's beacon", () => {
    const beacon = visit({ referrer: 'https://chat.openai.com/c/123' });
    expect(beacon).toMatchObject({
      url: 'https://api.ansvisor.test/track/abcdef123',
      s: 'chatgpt.com',
      v: AI_SOURCES_VERSION,
      r: 'https://chat.openai.com/c/123',
      u: 'https://acme.example/menu',
    });
  });

  it('counts a subdomain, and engines the old snippet missed', () => {
    expect(visit({ referrer: 'https://m.perplexity.ai/' }).s).toBe('perplexity.ai');
    expect(visit({ referrer: 'https://grok.com/' }).s).toBe('grok.com');
    expect(visit({ referrer: 'https://chat.deepseek.com/' }).s).toBe('deepseek.com');
  });

  it('falls back to utm_source, matched the same way', () => {
    expect(
      visit({ referrer: 'https://www.google.com/', search: '?utm_source=chatgpt.com' }).s,
    ).toBe('chatgpt.com');
    expect(visit({ search: '?utm_source=Perplexity' }).s).toBe('perplexity.ai');
    // A name inside another tag isn't an engine.
    expect(visit({ search: '?utm_source=newsletter-chatgpt-tips' })).toBeNull();
  });

  // #1283: a ChatGPT Shopping product card opens the product's feed link.
  it('counts a ChatGPT Shopping product card as ChatGPT, sending the URL that says so', () => {
    const search = '?utm_source=chatgpt.com&utm_medium=feed';
    for (const referrer of ['', 'https://chatgpt.com/']) {
      const beacon = visit({ referrer, search });
      expect(beacon, referrer).toMatchObject({
        s: 'chatgpt.com',
        v: AI_SOURCES_VERSION,
        u: `https://acme.example/menu${search}`,
      });
      // The server reads the surface from that URL.
      expect(classifyAiSurface(beacon.s, landingMedium(beacon.u))).toBe('shopping');
    }
    // A ChatGPT answer's link: plain ChatGPT.
    const answer = visit({ search: '?utm_source=chatgpt.com' });
    expect(answer.s).toBe('chatgpt.com');
    expect(classifyAiSurface(answer.s, landingMedium(answer.u))).toBeNull();
  });

  it('counts Bing only from a Copilot answer link', () => {
    expect(visit({ referrer: 'https://www.bing.com/ck/a?!&&p=abc' }).s).toBe('bing.com');
    expect(visit({ referrer: 'https://www.bing.com/search?q=coffee' })).toBeNull();
    expect(visit({ search: '?utm_source=bing' })).toBeNull();
  });

  it('sends nothing for other traffic, or twice on one page', () => {
    expect(visit({ referrer: 'https://notchatgpt.com/' })).toBeNull();
    expect(visit({ referrer: 'https://example.com/' })).toBeNull();
    expect(visit({ referrer: 'https://chatgpt.com/', alreadyTracked: true })).toBeNull();
  });

  it("sends the landing page's status as the browser saw it (AT-012)", () => {
    const from = { referrer: 'https://chatgpt.com/' };
    expect(visit({ ...from, navigation: { responseStatus: 404 } })).toMatchObject({
      st: 404,
      nf: 0,
    });
    // A 2xx page that only mentions 404s is an ordinary page.
    expect(
      visit({ ...from, navigation: { responseStatus: 200 }, title: 'How we fixed our 404s' }),
    ).toMatchObject({ st: 200, nf: 0 });
    // Any other status says it all, whatever the title.
    expect(
      visit({ ...from, navigation: { responseStatus: 404 }, title: 'Page not found' }),
    ).toMatchObject({ st: 404, nf: 0 });
  });

  // gkhngyk on #1192: a single-page app answers 200 and shows its own
  // not-found route, so soft 404s were never seen.
  it("reads a 2xx page's title as a soft 404 only when it's the not-found page's own", () => {
    const ok = { referrer: 'https://chatgpt.com/', navigation: { responseStatus: 200 } };
    for (const title of [
      '404',
      '404 | Acme Coffee',
      '404 Not Found',
      'Page Not Found – Acme',
      'Acme Coffee - Page not found',
      'Error 404 · Acme',
    ]) {
      expect(visit({ ...ok, title }), title).toMatchObject({ st: 200, nf: 1 });
    }
    for (const title of ['Error 404 explained', 'Lost and not found | Books', 'Menu · Acme']) {
      expect(visit({ ...ok, title }), title).toMatchObject({ st: 200, nf: 0 });
    }
  });

  // gkhngyk on #1247: the visit's beacon waited for load on every page.
  it('sends the visit at once, and says so later when the app shows its not-found page', () => {
    const { beacons, timers } = run({
      referrer: 'https://chatgpt.com/',
      navigation: { responseStatus: 200 },
      title: 'Acme Coffee',
      // The app's router resolves the route and shows its not-found page.
      then: ({ document, location }) => {
        document.title = 'Page not found | Acme Coffee';
        location.href = 'https://acme.example/elsewhere';
      },
    });
    expect(timers.map((t) => t.ms)).toEqual([1500]);
    expect(beacons).toHaveLength(2);
    expect(beacons[0]).toMatchObject({ st: 200, nf: 0, u: 'https://acme.example/menu' });
    // The address the visit landed on, not where the app went since; a mark, not a visit.
    expect(beacons[1]).toEqual({
      url: 'https://api.ansvisor.test/track/abcdef123',
      k: 'nf',
      u: 'https://acme.example/menu',
      s: 'chatgpt.com',
      a: 'Mozilla/5.0',
      st: 200,
    });
  });

  it("doesn't wait for the page to load, and checks the title again only after it", () => {
    const loading = run({
      referrer: 'https://chatgpt.com/',
      navigation: { responseStatus: 200 },
      readyState: 'loading',
      runTimers: false,
    });
    expect(loading.beacons).toHaveLength(1);
    expect(loading.timers).toHaveLength(0);
    loading.fire('window:load');
    expect(loading.timers).toHaveLength(1);
    // The title still reads as a page: nothing more.
    loading.timers[0].fn();
    expect(loading.beacons).toHaveLength(1);

    // Nothing to check again: a 404, or a title that already said not found.
    expect(
      run({ referrer: 'https://chatgpt.com/', navigation: { responseStatus: 404 } }).timers,
    ).toHaveLength(0);
    expect(
      run({ referrer: 'https://chatgpt.com/', navigation: { responseStatus: 200 }, title: '404' })
        .timers,
    ).toHaveLength(0);
  });

  it('says whether the title reads "not found" when the browser gives no status', () => {
    const from = { referrer: 'https://chatgpt.com/' };
    // Safari: no responseStatus on the entry, or no entry at all.
    expect(visit({ ...from, navigation: {}, title: 'Page Not Found – Acme' })).toMatchObject({
      st: 0,
      nf: 1,
    });
    expect(visit({ ...from, title: '404 | Acme Coffee' })).toMatchObject({ st: 0, nf: 1 });
    expect(visit({ ...from, navigation: null, title: 'Error 404' })).toMatchObject({ nf: 1 });
    // Not a 404: a number that contains 404, or an ordinary page.
    expect(visit({ ...from, title: 'Order #14045 shipped' })).toMatchObject({ st: 0, nf: 0 });
    expect(visit({ ...from, title: 'Menu · Acme Coffee' })).toMatchObject({ st: 0, nf: 0 });
  });

  it('names every listed host and alias as the server does', () => {
    for (const source of AI_SOURCES) {
      for (const host of source.hosts) {
        const path = source.referrerPath ?? '/';
        expect(visit({ referrer: `https://${host}${path}` })?.s, host).toBe(classifyAiSource(host));
      }
      for (const alias of source.aliases) {
        expect(visit({ search: `?utm_source=${alias}` })?.s ?? null, alias).toBe(
          classifyAiSource(alias, { origin: 'utm' }),
        );
      }
    }
  });
});

/**
 * Runs t.js installed with conversions (data-c="1", CE-017) on a page of the
 * site: `stored` is what localStorage already holds, `dataLayer` Google's,
 * `queue` the site's calls made before t.js loaded. Returns the beacons, the
 * storage, and the page's window, document listeners and history to go on.
 */
function runWithConversions({
  referrer = '',
  path = '/pricing',
  consent = null,
  stored = null,
  dataLayer,
  queue,
  installed = true,
  crypto,
  storageThrows = false,
  // The thank-you survey (00613): the tag's data-s="1", what the server
  // answers the snippet's question (none: no fetch, as in an old browser),
  // the tab's session storage, more of local storage, and the page's
  // <html lang>.
  survey = false,
  server,
  session,
  local,
  lang = 'en',
  // The page's iframes (00619), each { contentWindow, getAttribute, parentNode }.
  frames = [],
} = {}) {
  const sent = [];
  let sendsFail = false;
  const storage = new Map([
    ...(stored ? [['ansvisor_v', JSON.stringify(stored)]] : []),
    ...Object.entries(local ?? {}),
  ]);
  const sessionStore = session ?? new Map();
  const asks = [];
  const listeners = {};
  const on = (scope) => (type, fn) => (listeners[`${scope}:${type}`] ||= []).push(fn);
  const off = (scope) => (type, fn) => {
    listeners[`${scope}:${type}`] = (listeners[`${scope}:${type}`] || []).filter((f) => f !== fn);
  };
  const body = fakeElement('body');
  const window = { addEventListener: on('window') };
  if (dataLayer) window.dataLayer = dataLayer;
  if (queue) window.ansvisor = { q: queue };
  const attributes = {
    'data-t': 'abcdef123',
    ...(installed ? { 'data-c': '1' } : {}),
    ...(survey ? { 'data-s': '1' } : {}),
    ...(consent ? { 'data-consent': consent } : {}),
  };
  const location = {
    origin: 'https://acme.example',
    pathname: path,
    href: `https://acme.example${path}?email=ann@example.com`,
    search: '?email=ann@example.com',
  };
  const history = { pushState: (state, title, url) => (location.pathname = url) };
  window.history = history;
  const context = {
    window,
    document: {
      title: 'Acme',
      referrer,
      readyState: 'complete',
      addEventListener: on('document'),
      removeEventListener: off('document'),
      currentScript: {
        src: 'https://api.ansvisor.test/t.js',
        getAttribute: (name) => attributes[name] ?? null,
      },
      documentElement: { lang },
      body,
      getElementsByTagName: (tag) => (tag === 'iframe' ? frames : []),
      createElement: fakeElement,
      createTextNode: (data) => ({ data }),
    },
    location,
    history,
    sessionStorage: {
      getItem: (key) => sessionStore.get(key) ?? null,
      setItem: (key, value) => sessionStore.set(key, String(value)),
      removeItem: (key) => sessionStore.delete(key),
    },
    ...(server
      ? {
          fetch: (url, init) => {
            const question = JSON.parse(init.body);
            asks.push({ url, ...question });
            const answer = server(question);
            // No reply: the page was left before it came.
            if (!answer) return new Promise(() => {});
            return Promise.resolve({ status: answer.status, json: async () => answer.body });
          },
        }
      : {}),
    localStorage: storageThrows
      ? {
          getItem: () => {
            throw new Error('SecurityError');
          },
          setItem: () => {
            throw new Error('QuotaExceededError');
          },
          removeItem: () => {
            throw new Error('SecurityError');
          },
        }
      : {
          getItem: (key) => storage.get(key) ?? null,
          setItem: (key, value) => storage.set(key, String(value)),
          removeItem: (key) => storage.delete(key),
        },
    ...(crypto ? { crypto } : {}),
    setTimeout: () => {},
    navigator: {
      userAgent: 'Mozilla/5.0',
      language: 'en-US',
      sendBeacon: (url, blob) => {
        if (sendsFail) throw new Error('beacon failed');
        sent.push({ url, blob });
      },
    },
    screen: { width: 1440, height: 900 },
    URL,
    URLSearchParams,
    Blob: class {
      constructor(parts) {
        this.text = parts.join('');
      }
    },
    JSON,
    Date,
    String,
  };
  runInNewContext(SCRIPT, context);
  return {
    get beacons() {
      return sent.map((b) => JSON.parse(b.blob.text));
    },
    get stored() {
      return storage.has('ansvisor_v') ? JSON.parse(storage.get('ansvisor_v')) : null;
    },
    window,
    history,
    storage,
    submit: (form) => (listeners['document:submit'] || []).forEach((fn) => fn({ target: form })),
    listeners,
    location,
    failSends: () => {
      sendsFail = true;
    },
    popstate: () => (listeners['window:popstate'] || []).forEach((fn) => fn()),
    /** A message to the page, as an embed posts it (00619). */
    message: (data, origin, source = {}) =>
      (listeners['window:message'] || []).forEach((fn) => fn({ data, origin, source })),
    /** An event on the window, as HubSpot's new forms dispatch theirs. */
    dispatch: (type) => (listeners[`window:${type}`] || []).forEach((fn) => fn({ type })),
    asks,
    session: sessionStore,
    /** The survey card on the page, or null. */
    get card() {
      return body.children[0] ?? null;
    },
    key: (key) => (listeners['document:keydown'] || []).forEach((fn) => fn({ key })),
  };
}

/** An element as the survey card is built from: attributes, styles and children. */
function fakeElement(tag) {
  return {
    tagName: tag.toUpperCase(),
    style: {},
    attributes: {},
    children: [],
    parentNode: null,
    focus: vi.fn(),
    setAttribute(name, value) {
      this.attributes[name] = String(value);
    },
    appendChild(child) {
      child.parentNode = this;
      this.children.push(child);
      return child;
    },
    removeChild(child) {
      this.children = this.children.filter((c) => c !== child);
      child.parentNode = null;
      return child;
    },
  };
}

/** A node's text, its children's put together. */
const textOf = (node) =>
  typeof node.data === 'string' ? node.data : node.children.map(textOf).join('');

/** Every element under a node, depth first. */
const elementsOf = (node) =>
  (node.children ?? []).flatMap((child) => (child.tagName ? [child, ...elementsOf(child)] : []));

/** The card's buttons as they show: ×, the answers, then Skip. */
const buttonsOf = (card) => elementsOf(card).filter((n) => n.tagName === 'BUTTON');

/** The card's answer buttons, in their order. */
const answersOf = (card) => buttonsOf(card).slice(1, -1);

/** Lets the page's pending replies arrive. */
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

/** A form as the submit listener reads it: its attributes and the inputs it has. */
const form = (attributes = {}, inputs = ['email']) => ({
  tagName: 'FORM',
  // An input named "id" shadows the property: the snippet reads the attribute.
  id: { tagName: 'INPUT' },
  getAttribute: (name) => attributes[name] ?? null,
  // An input matches [attr=value] by its value, [attr*=value] by part of it.
  querySelector: (selector) =>
    [...selector.matchAll(/(\*?)=([\w-]+)\]/g)].some(([, part, value]) =>
      inputs.some((input) => (part ? input.includes(value) : input === value)),
    )
      ? {}
      : null,
});

const DAY = 24 * 60 * 60 * 1000;
const earlier = (days, extra = {}) => ({
  id: 'Vq3xT0mZ8kLp2RwYbN5sQa',
  f: { s: 'chatgpt.com', u: 'https://acme.example/blog/crm', at: Date.now() - days * DAY },
  ...extra,
});

describe('the tracking snippet with conversions (CE-017)', () => {
  it('keeps nothing in the browser and sends nothing new without data-c', () => {
    const page = runWithConversions({
      referrer: 'https://chatgpt.com/',
      installed: false,
      consent: 'always',
    });
    expect(page.beacons).toHaveLength(1);
    expect(page.stored).toBeNull();
    expect(page.window.ansvisor).toBeUndefined();
    // Other traffic, as ever: nothing at all.
    expect(runWithConversions({ installed: false }).beacons).toEqual([]);
  });

  it('keeps an AI visitor’s id only once the site says they agreed, and sends what waited then', () => {
    const page = runWithConversions({ referrer: 'https://chatgpt.com/', path: '/blog/crm' });
    // The visit goes as ever; the id waits.
    expect(page.beacons).toHaveLength(1);
    expect(page.stored).toBeNull();
    page.window.ansvisor('conversion', { type: 'newsletter' });
    expect(page.beacons).toHaveLength(1);

    page.window.ansvisor('consent', 'granted');
    expect(page.stored).toMatchObject({
      id: expect.stringMatching(/^[A-Za-z0-9_-]{22}$/),
      f: { s: 'chatgpt.com', u: 'https://acme.example/blog/crm' },
    });
    expect(page.beacons[1]).toMatchObject({
      k: 'cv',
      g: 'newsletter',
      o: 'call',
      id: page.stored.id,
      f: page.stored.f,
      // Never the query string.
      u: 'https://acme.example/blog/crm',
    });
  });

  it('keeps it at once with data-consent="always", and takes it back when the visitor says no', () => {
    const page = runWithConversions({ referrer: 'https://perplexity.ai/', consent: 'always' });
    expect(page.stored.f.s).toBe('perplexity.ai');
    page.window.ansvisor('consent', 'denied');
    expect(page.stored).toBeNull();
    page.window.ansvisor('conversion', { type: 'signup' });
    expect(page.beacons).toHaveLength(1);
  });

  it('follows Google Consent Mode: a grant keeps the id, an update that takes it back deletes it', () => {
    const dataLayer = [['consent', 'default', { analytics_storage: 'denied' }]];
    const page = runWithConversions({ referrer: 'https://chatgpt.com/', dataLayer });
    expect(page.stored).toBeNull();
    dataLayer.push(['consent', 'update', { analytics_storage: 'granted' }]);
    expect(page.stored).not.toBeNull();
    dataLayer.push(['consent', 'update', { analytics_storage: 'denied' }]);
    expect(page.stored).toBeNull();
  });

  it('sends the pages an AI visitor goes on to, single-page app routes too, without repeats', () => {
    const stored = earlier(2);
    const page = runWithConversions({ stored, consent: 'always' });
    expect(page.beacons).toEqual([
      {
        k: 'pv',
        id: 'Vq3xT0mZ8kLp2RwYbN5sQa',
        f: stored.f,
        u: 'https://acme.example/pricing',
      },
    ]);
    page.history.pushState({}, '', '/demo');
    page.popstate();
    expect(page.beacons.map((b) => b.u)).toEqual([
      'https://acme.example/pricing',
      'https://acme.example/demo',
    ]);
  });

  it('credits the first AI visit: a later one keeps it; past 30 days a new journey starts', () => {
    const again = runWithConversions({
      referrer: 'https://gemini.google.com/',
      stored: earlier(3),
      consent: 'always',
    });
    expect(again.stored.f.s).toBe('chatgpt.com');
    // This landing is a page of the journey too.
    expect(again.beacons.map((b) => b.k ?? 'visit')).toEqual(['visit', 'pv']);

    const later = runWithConversions({
      referrer: 'https://gemini.google.com/',
      stored: earlier(31),
      consent: 'always',
    });
    expect(later.stored.f.s).toBe('gemini.google.com');
    expect(later.stored.id).not.toBe('Vq3xT0mZ8kLp2RwYbN5sQa');
    // Not from an AI assistant, and the journey is over: nothing.
    expect(runWithConversions({ stored: earlier(31), consent: 'always' }).beacons).toEqual([]);
  });

  it('counts a form with an email field as a signup, unless it says otherwise or opts out', () => {
    const page = runWithConversions({ stored: earlier(1), consent: 'always' });
    page.submit(form({ id: 'trial' }));
    page.submit(form({ 'data-ansvisor-goal': 'demo', name: 'book-a-demo' }, ['email', 'text']));
    page.submit(form({ 'data-ansvisor': 'off' }));
    // A login, a search box: not conversions.
    page.submit(form({}, ['email', 'password']));
    page.submit(form({}, ['search']));
    expect(page.beacons.filter((b) => b.k === 'cv')).toEqual([
      expect.objectContaining({ g: 'signup', o: 'form', n: 'trial' }),
      expect.objectContaining({ g: 'demo', o: 'form', n: 'book-a-demo' }),
    ]);
  });

  it('runs the calls the site made before t.js loaded, and reads an order’s value and units', () => {
    const queue = [
      ['consent', 'granted'],
      ['conversion', { type: 'order', value: 129.5, currency: 'EUR', units: 2, order: 1001 }],
      ['conversion', { type: 'trial_to_paid' }],
    ];
    const page = runWithConversions({ referrer: 'https://chatgpt.com/', queue });
    expect(page.beacons.filter((b) => b.k === 'cv')).toEqual([
      expect.objectContaining({ g: 'order', val: 129.5, cur: 'EUR', q: 2, ref: '1001' }),
      // A type of the site's own: a custom goal named after it.
      expect.objectContaining({ g: 'custom', n: 'trial_to_paid' }),
    ]);
  });

  it('sends events the server stores as they are (traffic-events.js)', () => {
    const page = runWithConversions({ stored: earlier(1), consent: 'always' });
    page.window.ansvisor('conversion', { type: 'demo', label: 'pricing-demo' });
    const [pageview, conversion] = page.beacons.map((beacon) => eventRow('b1', beacon));
    expect(pageview).toMatchObject({ kind: 'page', url: 'https://acme.example/pricing' });
    expect(conversion).toMatchObject({
      kind: 'conversion',
      goal: 'demo',
      label: 'pricing-demo',
      origin: 'call',
      first_source: 'chatgpt.com',
    });
  });

  it('waits for the visitor’s own choice when Consent Mode’s default names a region', () => {
    // Google's own example: denied in the EU, granted elsewhere — this visitor may be in the EU.
    const dataLayer = [
      ['consent', 'default', { analytics_storage: 'denied', region: ['DE', 'FR'] }],
      ['consent', 'default', { analytics_storage: 'granted' }],
    ];
    const page = runWithConversions({ referrer: 'https://chatgpt.com/', dataLayer });
    page.window.ansvisor('conversion', { type: 'signup' });
    expect(page.stored).toBeNull();
    expect(page.beacons).toHaveLength(1);
    // The visitor says yes: the id is kept and what waited goes.
    dataLayer.push(['consent', 'update', { analytics_storage: 'granted' }]);
    expect(page.stored).not.toBeNull();
    expect(page.beacons.map((b) => b.k ?? 'visit')).toEqual(['visit', 'cv']);
  });

  it('never takes a default pushed after t.js as consent: only the visitor’s update grants', () => {
    // A CMP or GTM's Consent Initialization tag that runs after t.js, with Google's regional example.
    const page = runWithConversions({ referrer: 'https://chatgpt.com/' });
    page.window.dataLayer.push([
      'consent',
      'default',
      { analytics_storage: 'denied', region: ['DE'] },
    ]);
    page.window.dataLayer.push(['consent', 'default', { analytics_storage: 'granted' }]);
    page.window.ansvisor('conversion', { type: 'signup' });
    expect(page.stored).toBeNull();
    expect(page.beacons).toHaveLength(1);
  });

  it('pauses a returning visitor whose page denies by default, regional defaults or not', () => {
    const dataLayer = [
      ['consent', 'default', { analytics_storage: 'granted', region: ['US'] }],
      ['consent', 'default', { analytics_storage: 'denied' }],
    ];
    const page = runWithConversions({ stored: earlier(1), dataLayer });
    expect(page.beacons).toEqual([]);
    dataLayer.push(['consent', 'update', { analytics_storage: 'granted' }]);
    expect(page.beacons.map((b) => b.k)).toEqual(['pv']);
  });

  it('takes a "denied" the site queued before t.js before keeping or sending anything', () => {
    const page = runWithConversions({
      stored: earlier(1),
      consent: 'always',
      queue: [['consent', 'denied']],
    });
    expect(page.beacons).toEqual([]);
    expect(page.stored).toBeNull();
  });

  it('keeps the AI landing through a "denied" the visitor takes back: the grant keeps it and sends what waited', () => {
    const dataLayer = [];
    const page = runWithConversions({ referrer: 'https://chatgpt.com/', dataLayer });
    // A banner pushing the visitor's state before they choose.
    dataLayer.push(['consent', 'update', { analytics_storage: 'denied' }]);
    expect(page.stored).toBeNull();
    page.window.ansvisor('conversion', { type: 'demo' });
    dataLayer.push(['consent', 'update', { analytics_storage: 'granted' }]);
    expect(page.stored.f.s).toBe('chatgpt.com');
    expect(page.beacons.filter((b) => b.k === 'cv')).toMatchObject([
      { g: 'demo', f: { s: 'chatgpt.com' } },
    ]);
    // The site's call says no again: the stored id goes, what waited too.
    page.window.ansvisor('consent', 'denied');
    expect(page.stored).toBeNull();
  });

  it('runs the queued consent calls first: a "denied" queued after a conversion still comes first', () => {
    const page = runWithConversions({
      stored: earlier(1),
      queue: [
        ['conversion', { type: 'demo' }],
        ['consent', 'denied'],
      ],
    });
    expect(page.beacons).toEqual([]);
    expect(page.stored).toBeNull();
  });

  it('adds no hooks for a visitor it doesn’t follow: no dataLayer, push, route or form hook', () => {
    // A server that would say yes to the survey: without data-s it's never asked.
    const yes = () => ({ status: 200, body: { survey: true, copy: surveyCopy('en') } });
    const page = runWithConversions({ referrer: '', consent: 'always', server: yes });
    const pushState = page.history.pushState;
    expect(page.window.dataLayer).toBeUndefined();
    expect(page.window.history.pushState).toBe(pushState);
    expect(page.listeners['document:submit']).toBeUndefined();
    expect(page.listeners['window:popstate']).toBeUndefined();
    // The site's calls still find ansvisor() and do nothing.
    page.window.ansvisor('conversion', { type: 'signup' });
    page.window.ansvisor('consent', 'granted');
    expect(page.beacons).toEqual([]);
    expect(page.stored).toBeNull();
    // No thank-you survey (00613) without data-s="1": nothing asked, nothing noted.
    expect(page.asks).toEqual([]);
    expect(page.session.size).toBe(0);
    expect(page.storage.size).toBe(0);
  });

  it('never stops the site’s own push or route change when its own part fails', () => {
    const page = runWithConversions({ stored: earlier(1) });
    page.failSends();
    expect(() => page.window.history.pushState({}, '', '/checkout')).not.toThrow();
    expect(page.location.pathname).toBe('/checkout');
    expect(() => page.popstate()).not.toThrow();
    // A grant sending what waited, with the beacon failing: the push still goes in.
    const dataLayer = [];
    const landing = runWithConversions({ referrer: 'https://chatgpt.com/', dataLayer });
    landing.window.ansvisor('conversion', { type: 'demo' });
    landing.failSends();
    expect(() =>
      dataLayer.push(['consent', 'update', { analytics_storage: 'granted' }]),
    ).not.toThrow();
    expect(dataLayer).toHaveLength(1);
  });

  it('takes an id kept earlier as the visitor’s consent then, on the pages after', () => {
    const page = runWithConversions({ stored: earlier(1) });
    page.window.ansvisor('conversion', { type: 'demo' });
    expect(page.beacons.map((b) => b.k)).toEqual(['pv', 'cv']);
  });

  it('pauses an "always" site whose Consent Mode default denies it, until it’s granted', () => {
    const dataLayer = [['consent', 'default', { analytics_storage: 'denied' }]];
    const page = runWithConversions({
      referrer: 'https://chatgpt.com/',
      consent: 'always',
      dataLayer,
    });
    expect(page.stored).toBeNull();
    page.window.ansvisor('conversion', { type: 'order', value: 10, currency: 'USD' });
    expect(page.beacons).toHaveLength(1);
    dataLayer.push(['consent', 'update', { analytics_storage: 'granted' }]);
    expect(page.beacons[1]).toMatchObject({ k: 'cv', g: 'order', val: 10 });
  });

  it('listens to Consent Mode on a page whose dataLayer isn’t there yet', () => {
    const page = runWithConversions({ referrer: 'https://chatgpt.com/' });
    page.window.dataLayer.push(['consent', 'update', { analytics_storage: 'granted' }]);
    expect(page.stored).not.toBeNull();
  });

  it('sends a value, units and an order only as the server takes them', () => {
    const page = runWithConversions({ stored: earlier(1), consent: 'always' });
    page.window.ansvisor('conversion', {
      type: 'order',
      value: Number.NaN,
      units: 1.5,
      currency: 'EUR',
    });
    page.window.ansvisor('conversion', {
      type: 'order',
      value: '49.90',
      units: 2,
      order: 'x'.repeat(300),
    });
    page.window.ansvisor('conversion', 'demo');
    const [nan, text, short] = page.beacons.filter((b) => b.k === 'cv');
    expect(nan).not.toHaveProperty('val');
    expect(nan).not.toHaveProperty('q');
    expect(text).toMatchObject({ val: 49.9, q: 2 });
    expect(text.ref).toHaveLength(200);
    expect(short).toMatchObject({ g: 'demo' });
    // Each makes a row (or, past the server's own limits, still none that fails).
    expect(eventRow('b1', nan)).not.toBeNull();
    expect(eventRow('b1', short)).not.toBeNull();
  });

  it('counts a form once a page, a signup with a new password, and an email field by its name', () => {
    const page = runWithConversions({ stored: earlier(1), consent: 'always' });
    const trial = form({ id: 'trial' });
    page.submit(trial);
    page.submit(trial);
    page.submit(form({ name: 'join' }, ['email', 'password', 'new-password']));
    page.submit(form({ name: 'subscribe' }, ['email-field']));
    expect(page.beacons.filter((b) => b.k === 'cv').map((b) => b.n)).toEqual([
      'trial',
      'join',
      'subscribe',
    ]);
  });

  it('makes the id from crypto where there is one, and deletes one past its 30 days', () => {
    const crypto = { getRandomValues: (bytes) => bytes.fill(1) };
    const page = runWithConversions({
      referrer: 'https://chatgpt.com/',
      consent: 'always',
      crypto,
    });
    expect(page.stored.id).toBe('B'.repeat(22));
    const expired = runWithConversions({ stored: earlier(31) });
    expect(expired.storage.has('ansvisor_v')).toBe(false);
  });

  it('still sends the visit, and breaks nothing, where storage throws', () => {
    const page = runWithConversions({
      referrer: 'https://chatgpt.com/',
      consent: 'always',
      storageThrows: true,
    });
    page.window.ansvisor('conversion', { type: 'signup' });
    expect(page.beacons.map((b) => b.k ?? 'visit')).toEqual(['visit', 'cv']);
  });

  it('sends nothing for a visitor who never came from an AI assistant', () => {
    const page = runWithConversions({ consent: 'always' });
    page.window.ansvisor('conversion', { type: 'signup' });
    page.submit(form({ id: 'trial' }));
    expect(page.beacons).toEqual([]);
    expect(page.stored).toBeNull();
  });
});

/** The conversions a page sent, without its pageviews. */
const conversionsOf = (page) => page.beacons.filter((b) => b.k === 'cv');

/** What gtag() pushes to dataLayer: its arguments object. */
function gtag() {
  return arguments;
}

/** An element as the snippet walks up from an embed's frame: its attributes and parent. */
const element = (attributes = {}, parentNode = null) => ({
  getAttribute: (name) => attributes[name] ?? null,
  parentNode,
});

describe('the site’s own events and embedded forms (00619)', () => {
  it('counts a GA4 purchase pushed to dataLayer as an order with its amount, and nothing else', () => {
    const dataLayer = [];
    const page = runWithConversions({ stored: earlier(1), consent: 'always', dataLayer });
    dataLayer.push({
      event: 'purchase',
      ecommerce: {
        transaction_id: 'T1001',
        value: 129.5,
        currency: 'EUR',
        items: [{ item_name: 'Ceramic mug', price: 129.5, quantity: 1 }],
      },
      user_data: { email: 'ann@example.com' },
    });
    const [order] = conversionsOf(page);
    expect(order).toEqual({
      k: 'cv',
      g: 'order',
      o: 'analytics',
      ref: 'T1001',
      val: 129.5,
      cur: 'EUR',
      id: page.stored.id,
      f: page.stored.f,
      u: 'https://acme.example/pricing',
    });
    expect(JSON.stringify(page.beacons)).not.toMatch(/mug|ann@example|quantity/i);
    // The site's own push still goes in.
    expect(dataLayer).toHaveLength(1);
    // The server makes it an order with its amount.
    expect(eventRow('b1', order)).toMatchObject({
      kind: 'conversion',
      goal: 'order',
      origin: 'analytics',
      value: 129.5,
      currency: 'EUR',
    });
  });

  it('reads gtag events and those queued before t.js, each order once a page, only with its id', () => {
    const dataLayer = [
      gtag('event', 'purchase', { transaction_id: 1001, value: '59.90', currency: 'USD' }),
    ];
    const page = runWithConversions({ stored: earlier(1), consent: 'always', dataLayer });
    // The same order again (a second tag firing), one without its id, others.
    dataLayer.push(
      gtag('event', 'purchase', { transaction_id: 1001, value: 59.9, currency: 'USD' }),
    );
    dataLayer.push(gtag('event', 'purchase', { value: 10, currency: 'USD' }));
    dataLayer.push({ ecommerce: null });
    dataLayer.push(gtag('event', 'add_to_cart', { value: 10, currency: 'USD' }));
    dataLayer.push({ event: 'purchase', transaction_id: 'T-2', value: 20, currency: 'try' });
    expect(conversionsOf(page)).toEqual([
      expect.objectContaining({ g: 'order', o: 'analytics', ref: '1001', val: 59.9, cur: 'USD' }),
      // An event that keeps its fields at the top: read there.
      expect.objectContaining({ g: 'order', o: 'analytics', ref: 'T-2', val: 20, cur: 'try' }),
    ]);
  });

  it('counts a generate_lead as a signup form, once a page', () => {
    const dataLayer = [];
    const page = runWithConversions({ stored: earlier(1), consent: 'always', dataLayer });
    dataLayer.push({ event: 'generate_lead', value: 50, currency: 'EUR', form_email: 'x@y.z' });
    dataLayer.push(gtag('event', 'generate_lead'));
    page.history.pushState({}, '', '/contact/thanks');
    dataLayer.push(gtag('event', 'generate_lead'));
    expect(conversionsOf(page)).toEqual([
      expect.objectContaining({ g: 'signup', o: 'analytics', val: 50, cur: 'EUR' }),
      expect.objectContaining({
        g: 'signup',
        o: 'analytics',
        u: 'https://acme.example/contact/thanks',
      }),
    ]);
    expect(JSON.stringify(page.beacons)).not.toContain('x@y.z');
  });

  it('waits for the visitor’s consent as a call does, and drops what waited on a refusal', () => {
    const dataLayer = [];
    const page = runWithConversions({ referrer: 'https://chatgpt.com/', dataLayer });
    dataLayer.push({
      event: 'purchase',
      ecommerce: { transaction_id: 'T1', value: 5, currency: 'EUR' },
    });
    page.message({ type: 'form-submit' }, 'https://form.typeform.com');
    expect(conversionsOf(page)).toEqual([]);
    page.window.ansvisor('consent', 'granted');
    expect(conversionsOf(page).map((b) => b.o)).toEqual(['analytics', 'embed']);

    const refused = runWithConversions({ referrer: 'https://chatgpt.com/', dataLayer: [] });
    refused.window.dataLayer.push({ event: 'generate_lead' });
    refused.window.ansvisor('consent', 'denied');
    refused.window.ansvisor('consent', 'granted');
    expect(conversionsOf(refused)).toEqual([]);
  });

  it('listens to nothing new without conversions, or for a visitor it doesn’t follow', () => {
    const queued = () => [
      { event: 'purchase', ecommerce: { transaction_id: 'T1', value: 5, currency: 'EUR' } },
    ];
    const off = runWithConversions({
      referrer: 'https://chatgpt.com/',
      installed: false,
      consent: 'always',
      dataLayer: queued(),
    });
    expect(off.window.dataLayer.push).toBe(Array.prototype.push);
    expect(off.listeners['window:message']).toBeUndefined();
    expect(off.listeners['window:hs-form-event:on-submission:success']).toBeUndefined();
    expect(conversionsOf(off)).toEqual([]);

    const stranger = runWithConversions({ consent: 'always', dataLayer: queued() });
    expect(stranger.window.dataLayer.push).toBe(Array.prototype.push);
    expect(stranger.listeners['window:message']).toBeUndefined();
    expect(stranger.beacons).toEqual([]);
  });

  it('counts Typeform, Calendly and HubSpot from their own messages, their origin checked', () => {
    const typeform = { contentWindow: {}, ...element() };
    const calendly = { contentWindow: {}, ...element() };
    const page = runWithConversions({
      stored: earlier(1),
      consent: 'always',
      frames: [typeform, calendly],
    });
    // Not submissions, or not from the vendor: nothing.
    page.message(
      { type: 'form-ready', embedId: 'e1' },
      'https://form.typeform.com',
      typeform.contentWindow,
    );
    page.message({ type: 'form-submit' }, 'https://typeform.com.evil.example');
    page.message({ type: 'form-submit' }, 'http://form.typeform.com');
    page.message('{"type":"form-submit"}', 'https://form.typeform.com');
    page.message({ event: 'calendly.date_and_time_selected' }, 'https://calendly.com');
    page.message({ event: 'calendly.event_scheduled' }, 'https://evil.example');
    page.message(
      {
        type: 'hsFormCallback',
        eventName: 'onBeforeFormSubmit',
        data: [{ name: 'email', value: 'ann@example.com' }],
      },
      'https://acme.example',
    );
    page.message({ type: 'hsFormCallback', eventName: 'onFormSubmitted' }, 'https://evil.example');
    expect(conversionsOf(page)).toEqual([]);

    page.message(
      { type: 'form-submit', embedId: 'e1', responseId: 'r1' },
      'https://form.typeform.com',
      typeform.contentWindow,
    );
    page.message(
      {
        event: 'calendly.event_scheduled',
        payload: { invitee: { uri: 'https://api.calendly.com/scheduled_events/E/invitees/I' } },
      },
      'https://calendly.com',
      calendly.contentWindow,
    );
    page.message(
      {
        type: 'hsFormCallback',
        eventName: 'onFormSubmitted',
        id: 'f-1',
        data: { submissionValues: { email: 'ann@example.com', phone: '+905550000000' } },
      },
      'https://acme.example',
    );
    // The new HubSpot forms' event for the same form: once a page.
    page.dispatch('hs-form-event:on-submission:success');
    // A second submission of the same embed on the page: once.
    page.message({ type: 'form-submit' }, 'https://form.typeform.com', typeform.contentWindow);
    expect(conversionsOf(page)).toEqual([
      expect.objectContaining({ g: 'signup', o: 'embed', n: 'Typeform' }),
      expect.objectContaining({ g: 'demo', o: 'embed', n: 'Calendly' }),
      expect.objectContaining({ g: 'signup', o: 'embed', n: 'HubSpot' }),
    ]);
    // Whole values: a random page id can hold 555, or f-1, by chance.
    expect(JSON.stringify(page.beacons)).not.toMatch(
      /ann@example|5550000|invitee|responseId|"r1"|"f-1"/,
    );
    expect(eventRow('b1', conversionsOf(page)[1])).toMatchObject({
      goal: 'demo',
      origin: 'embed',
      label: 'Calendly',
    });
  });

  it('counts HubSpot’s new forms and HubSpot-hosted messages too', () => {
    const page = runWithConversions({ stored: earlier(1), consent: 'always' });
    page.dispatch('hs-form-event:on-submission:success');
    const framed = runWithConversions({ stored: earlier(1), consent: 'always' });
    framed.message(
      { type: 'hsFormCallback', eventName: 'onFormSubmitted' },
      'https://forms.hsforms.com',
    );
    expect([...conversionsOf(page), ...conversionsOf(framed)]).toEqual([
      expect.objectContaining({ g: 'signup', o: 'embed', n: 'HubSpot' }),
      expect.objectContaining({ g: 'signup', o: 'embed', n: 'HubSpot' }),
    ]);
  });

  it('takes an embed’s goal and label from its frame or around it, and leaves out one that opts out', () => {
    const around = element({ 'data-ansvisor-goal': 'booking', 'data-ansvisor-label': 'consult' });
    const booking = { contentWindow: {}, ...element({}, around) };
    const optedOut = { contentWindow: {}, ...element({}, element({ 'data-ansvisor': 'off' })) };
    const page = runWithConversions({
      stored: earlier(1),
      consent: 'always',
      frames: [booking, optedOut],
    });
    page.message({ type: 'form-submit' }, 'https://form.typeform.com', optedOut.contentWindow);
    page.message(
      { event: 'calendly.event_scheduled' },
      'https://calendly.com',
      booking.contentWindow,
    );
    expect(conversionsOf(page)).toEqual([
      expect.objectContaining({ g: 'booking', o: 'embed', n: 'consult' }),
    ]);
  });

  it('never stops the site’s own push when its own part fails', () => {
    const dataLayer = [];
    const page = runWithConversions({ stored: earlier(1), consent: 'always', dataLayer });
    page.failSends();
    const throwing = {
      get event() {
        throw new Error('getter');
      },
    };
    expect(() => dataLayer.push(throwing)).not.toThrow();
    expect(() =>
      dataLayer.push({
        event: 'purchase',
        ecommerce: { transaction_id: 'T9', value: 1, currency: 'EUR' },
      }),
    ).not.toThrow();
    expect(dataLayer).toHaveLength(2);
    expect(() => page.message({ type: 'form-submit' }, 'https://form.typeform.com')).not.toThrow();
  });
});

describe('the thank-you survey (00613)', () => {
  const MINUTE = 60 * 1000;
  // A site that turned the survey on uses the tag with data-s="1".
  const run = (options) => runWithConversions({ survey: true, ...options });
  // The server as routes/traffic.js answers: the card's words in the page's
  // language, or nothing (204) for a brand without the survey.
  const on = (question) => ({ status: 200, body: { survey: true, copy: surveyCopy(question.l) } });
  const off = () => ({ status: 204 });
  const note = (page) => JSON.parse(page.session.get('ansvisor_sq') ?? 'null');

  it('asks after any visitor’s conversion, and shows the card only on a yes', async () => {
    const page = run({ consent: 'always', server: on });
    page.window.ansvisor('conversion', { type: 'order', value: 59, currency: 'EUR' });
    // The question carries the site's origin and language, nothing of the visitor.
    expect(page.asks).toEqual([
      {
        url: 'https://api.ansvisor.test/track/abcdef123',
        k: 'sq',
        u: 'https://acme.example',
        l: 'en',
      },
    ]);
    await settle();
    expect(page.card).not.toBeNull();
    expect(textOf(page.card)).toContain('How did you hear about us?');
    expect(page.card.attributes).toMatchObject({
      role: 'region',
      'aria-label': 'How did you hear about us?',
    });
    expect(page.card.style.cssText).toContain('position:fixed');
    expect(page.card.style.cssText).toContain('right:16px');
    // Unbranded, and it never takes the focus.
    expect(textOf(page.card)).not.toMatch(/ansvisor/i);
    expect(elementsOf(page.card).some((n) => n.focus.mock.calls.length > 0)).toBe(false);
    // Nothing is sent until the visitor answers; the browser isn't asked again for 90 days.
    expect(page.beacons).toEqual([]);
    expect(Number(page.storage.get('ansvisor_s'))).toBeGreaterThan(Date.now() - MINUTE);
  });

  it('sends the answer with its conversion: no id kept without consent, nothing typed', async () => {
    const page = run({ server: on });
    page.window.ansvisor('conversion', {
      type: 'order',
      value: 59,
      currency: 'EUR',
      order: '1001',
    });
    await settle();
    answersOf(page.card)
      .find((b) => textOf(b) === 'ChatGPT')
      .onclick();
    const [answer] = page.beacons;
    expect(answer).toEqual({
      k: 'sv',
      id: expect.stringMatching(/^[A-Za-z0-9_-]{22}$/),
      u: 'https://acme.example/pricing',
      a: 'chatgpt',
      g: 'order',
      o: 'call',
      val: 59,
      cur: 'EUR',
    });
    // Answered, the card goes, and so does the tab's note.
    expect(page.card).toBeNull();
    expect(note(page)).toBeNull();
    // The server stores it as it is (traffic-survey.js): no AI visit.
    expect(surveyRow('b1', answer)).toMatchObject({ ai_visit: false, ai_source: null });
  });

  it('says whether the browser had an AI first visit, with the visitor’s id only once kept', async () => {
    const followed = run({ stored: earlier(1), server: on });
    followed.window.ansvisor('conversion', 'demo');
    await settle();
    answersOf(followed.card)[0].onclick();
    const answer = followed.beacons.find((b) => b.k === 'sv');
    expect(answer).toMatchObject({ id: earlier(1).id, s: 'chatgpt.com', g: 'demo' });
    expect(surveyRow('b1', answer)).toMatchObject({ ai_visit: true, ai_source: 'chatgpt.com' });

    // Landed from ChatGPT, consent not given yet: its source, and an id of its own.
    const landing = run({ referrer: 'https://chatgpt.com/', server: on });
    landing.window.ansvisor('conversion', 'demo');
    await settle();
    answersOf(landing.card)[0].onclick();
    expect(landing.beacons.find((b) => b.k === 'sv')).toMatchObject({ s: 'chatgpt.com' });
    // The journey itself still waits for consent.
    expect(landing.stored).toBeNull();
    expect(landing.beacons.filter((b) => b.k === 'cv')).toEqual([]);
  });

  it('shows nothing on a no, and forgets the conversion', async () => {
    const page = run({ server: off });
    page.window.ansvisor('conversion', 'signup');
    expect(note(page)).toMatchObject({ g: 'signup', o: 'call' });
    await settle();
    expect(page.card).toBeNull();
    expect(note(page)).toBeNull();
    expect(page.storage.has('ansvisor_s')).toBe(false);
  });

  it('asks a browser once in 90 days', () => {
    const DAY_MS = 24 * 60 * MINUTE;
    const seen = run({
      server: on,
      local: { ansvisor_s: String(Date.now() - 89 * DAY_MS) },
    });
    seen.window.ansvisor('conversion', 'signup');
    seen.submit(form({ id: 'trial' }));
    expect(seen.asks).toEqual([]);
    expect(note(seen)).toBeNull();

    const later = run({
      server: on,
      local: { ansvisor_s: String(Date.now() - 91 * DAY_MS) },
    });
    later.window.ansvisor('conversion', 'signup');
    expect(later.asks).toHaveLength(1);
  });

  it('shows it on the next page when a form leaves this one, within 10 minutes', async () => {
    // The reply never comes: the form's page is left first.
    const leaving = run({ server: () => null });
    leaving.submit(form({ id: 'trial' }));
    expect(leaving.asks).toHaveLength(1);
    expect(note(leaving)).toMatchObject({
      g: 'signup',
      o: 'form',
      u: 'https://acme.example/pricing',
    });

    const thanks = run({ path: '/thanks', server: on, session: leaving.session });
    expect(thanks.asks).toHaveLength(1);
    await settle();
    answersOf(thanks.card)[0].onclick();
    expect(thanks.beacons.find((b) => b.k === 'sv')).toMatchObject({
      g: 'signup',
      o: 'form',
      u: 'https://acme.example/pricing',
    });

    // Past 10 minutes the note is dropped, unasked.
    const old = new Map([
      ['ansvisor_sq', JSON.stringify({ at: Date.now() - 11 * MINUTE, g: 'signup', o: 'form' })],
    ]);
    const late = run({ server: on, session: old });
    expect(late.asks).toEqual([]);
    expect(late.session.has('ansvisor_sq')).toBe(false);
  });

  it('shows a card again only when its page was left within seconds', async () => {
    const at = Date.now() - MINUTE;
    const noted = (shownAgo) =>
      new Map([
        ['ansvisor_sq', JSON.stringify({ at, sh: Date.now() - shownAgo, g: 'order', o: 'call' })],
      ]);
    const again = run({ server: on, session: noted(2000) });
    await settle();
    expect(again.card).not.toBeNull();

    const gone = run({ server: on, session: noted(20000) });
    expect(gone.asks).toEqual([]);
    expect(gone.session.has('ansvisor_sq')).toBe(false);
  });

  it('closes with Esc, × or Skip, sending nothing', async () => {
    for (const close of [
      (page) => page.key('Escape'),
      (page) => buttonsOf(page.card)[0].onclick(),
      (page) => buttonsOf(page.card).at(-1).onclick(),
    ]) {
      const page = run({ server: on });
      page.window.ansvisor('conversion', 'signup');
      await settle();
      expect(page.card).not.toBeNull();
      close(page);
      expect(page.card).toBeNull();
      expect(page.beacons).toEqual([]);
      expect(note(page)).toBeNull();
      expect(page.listeners['document:keydown']).toEqual([]);
    }
  });

  it('offers every answer once, as buttons, in a new order with Other last', async () => {
    const orders = new Set();
    for (let i = 0; i < 20; i += 1) {
      const page = run({ server: on });
      page.window.ansvisor('conversion', 'signup');
      await settle();
      const labels = answersOf(page.card).map(textOf);
      expect([...labels].sort()).toEqual([
        'ChatGPT',
        'Copilot',
        'Gemini',
        'Google',
        'Other',
        'Perplexity',
        'Recommendation',
        'Social media',
      ]);
      expect(labels.at(-1)).toBe('Other');
      for (const button of buttonsOf(page.card)) expect(button.attributes.type).toBe('button');
      expect(buttonsOf(page.card)[0].attributes['aria-label']).toBe('Close');
      orders.add(labels.join());
    }
    expect(orders.size).toBeGreaterThan(1);
    expect(SURVEY_ANSWERS).toHaveLength(8);
  });

  it('asks in the page’s language, right to left for Arabic', async () => {
    const turkish = run({ server: on, lang: 'tr-TR' });
    turkish.window.ansvisor('conversion', 'signup');
    expect(turkish.asks[0].l).toBe('tr');
    await settle();
    expect(textOf(turkish.card)).toContain('Bizi nereden duydunuz?');

    const arabic = run({ server: on, lang: 'ar' });
    arabic.window.ansvisor('conversion', 'signup');
    await settle();
    expect(arabic.card.attributes.dir).toBe('rtl');
    expect(arabic.card.style.cssText).toContain('left:16px');
  });

  it('asks nothing without the conversions tag, fetch or storage, and breaks nothing', () => {
    const untagged = run({ installed: false, server: on });
    expect(untagged.listeners['document:submit']).toBeUndefined();
    expect(untagged.asks).toEqual([]);

    const noFetch = run({});
    expect(() => noFetch.window.ansvisor('conversion', 'signup')).not.toThrow();
    expect(() => noFetch.submit(form({ id: 'trial' }))).not.toThrow();

    const blocked = run({ server: on, storageThrows: true });
    blocked.window.ansvisor('conversion', 'signup');
    expect(blocked.asks).toEqual([]);
  });

  it('asks nothing and notes nothing on a tag without data-s="1", as before the survey', async () => {
    // A noted conversion from an earlier page isn't asked about either.
    const session = new Map([['ansvisor_sq', JSON.stringify({ at: Date.now(), g: 'demo' })]]);
    const followed = runWithConversions({
      stored: earlier(1),
      consent: 'always',
      server: on,
      session,
    });
    followed.window.ansvisor('conversion', { type: 'order', value: 59, currency: 'EUR' });
    followed.submit(form({ id: 'trial' }));
    await settle();
    // The journey's conversions go as they did; no question, no card, no new note.
    expect(followed.beacons.map((b) => [b.k, b.g])).toEqual([
      ['pv', undefined],
      ['cv', 'order'],
      ['cv', 'signup'],
    ]);
    expect(followed.asks).toEqual([]);
    expect(followed.card).toBeNull();
    expect([...followed.session.keys()]).toEqual(['ansvisor_sq']);
    expect(followed.storage.has('ansvisor_s')).toBe(false);
    expect(followed.listeners['document:submit']).toHaveLength(1);

    const visitor = runWithConversions({ consent: 'always', server: on });
    visitor.window.ansvisor('conversion', 'signup');
    expect(visitor.listeners['document:submit']).toBeUndefined();
    expect(visitor.asks).toEqual([]);
    expect(visitor.session.size).toBe(0);
  });
});
