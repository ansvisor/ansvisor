import { runInNewContext } from 'vm';
import { describe, expect, it, vi } from 'vitest';
import { buildTrackingScript } from './tracking-script.js';
import { eventRow } from './traffic-events.js';
import { testEvent } from './conversion-tag-status.js';

vi.mock('../config/supabase.js', () => ({ default: {} }));

/**
 * The snippet's test mode (00615): the conversions card's Test link opens
 * the site with ?ansvisor_test=1, and a tag with conversions (data-c="1")
 * follows that browser for the tab's session as if it came from an AI
 * assistant, marking all it sends as a test. No visit, nothing in
 * localStorage, consent as ever. Run here in a stand-in browser.
 */

const SCRIPT = buildTrackingScript();

/**
 * Runs t.js on a page of the site: `search` is the address's query string,
 * `session` the test state sessionStorage already holds, `stored` the
 * 30-day id localStorage holds. Returns the beacons, both storages, and the
 * page's window, forms and history to go on.
 */
function run({
  search = '?ansvisor_test=1',
  referrer = '',
  path = '/pricing',
  consent = 'always',
  installed = true,
  session = null,
  stored = null,
  dataLayer,
  sessionThrows = false,
} = {}) {
  const sent = [];
  const local = new Map(stored ? [['ansvisor_v', JSON.stringify(stored)]] : []);
  const tab = new Map(session ? [['ansvisor_t', JSON.stringify(session)]] : []);
  const listeners = {};
  const on = (scope) => (type, fn) => (listeners[`${scope}:${type}`] ||= []).push(fn);
  const window = { addEventListener: on('window') };
  if (dataLayer) window.dataLayer = dataLayer;
  const attributes = {
    'data-t': 'abcdef123',
    ...(installed ? { 'data-c': '1' } : {}),
    ...(consent ? { 'data-consent': consent } : {}),
  };
  const location = {
    origin: 'https://acme.example',
    pathname: path,
    href: `https://acme.example${path}${search}`,
    search,
  };
  const history = { pushState: (state, title, url) => (location.pathname = url) };
  window.history = history;
  const storage = (map) => ({
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => map.set(key, String(value)),
    removeItem: (key) => map.delete(key),
  });
  const throwing = () => {
    throw new Error('SecurityError');
  };
  runInNewContext(SCRIPT, {
    window,
    document: {
      title: 'Acme',
      referrer,
      readyState: 'complete',
      addEventListener: on('document'),
      currentScript: {
        src: 'https://api.ansvisor.test/t.js',
        getAttribute: (name) => attributes[name] ?? null,
      },
    },
    location,
    history,
    localStorage: storage(local),
    sessionStorage: sessionThrows
      ? { getItem: throwing, setItem: throwing, removeItem: throwing }
      : storage(tab),
    setTimeout: () => {},
    navigator: {
      userAgent: 'Mozilla/5.0',
      language: 'en-US',
      sendBeacon: (url, blob) => sent.push(blob),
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
  return {
    get beacons() {
      return sent.map((blob) => JSON.parse(blob.text));
    },
    get stored() {
      return local.has('ansvisor_v') ? JSON.parse(local.get('ansvisor_v')) : null;
    },
    get session() {
      return tab.has('ansvisor_t') ? JSON.parse(tab.get('ansvisor_t')) : null;
    },
    window,
    history,
    submit: (form) => (listeners['document:submit'] || []).forEach((fn) => fn({ target: form })),
  };
}

/** A form with an email field, as the submit listener reads it. */
const signupForm = (id) => ({
  tagName: 'FORM',
  getAttribute: (name) => (name === 'id' ? id : null),
  querySelector: (selector) => (selector.includes('type=email') ? {} : null),
});

const DAY = 24 * 60 * 60 * 1000;
const realJourney = () => ({
  id: 'Vq3xT0mZ8kLp2RwYbN5sQa',
  f: { s: 'chatgpt.com', u: 'https://acme.example/blog/crm', at: Date.now() - DAY },
});

describe('the tracking snippet’s test mode (00615)', () => {
  it('follows a browser opened from the Test link as an AI visitor, marking all it sends, with no visit', () => {
    const page = run();
    // The landing sends nothing: no visit's beacon, and no page of a journey yet.
    expect(page.beacons).toEqual([]);
    page.window.ansvisor('conversion', { type: 'demo' });
    page.history.pushState({}, '', '/thanks');
    page.submit(signupForm('trial'));
    const [call, pageview, form] = page.beacons;
    expect(call).toEqual({
      k: 'cv',
      g: 'demo',
      o: 'call',
      id: expect.stringMatching(/^ansvisor-test-[a-z0-9]+$/),
      f: { s: 'test', u: 'https://acme.example/pricing', at: expect.any(Number) },
      u: 'https://acme.example/pricing',
      test: 1,
    });
    expect(pageview).toMatchObject({ k: 'pv', u: 'https://acme.example/thanks', test: 1 });
    expect(form).toMatchObject({ k: 'cv', g: 'signup', o: 'form', n: 'trial', test: 1 });
    // One test id for the tab, in sessionStorage only.
    expect(new Set(page.beacons.map((b) => b.id)).size).toBe(1);
    expect(page.session).toEqual({ id: call.id, f: call.f });
    expect(page.stored).toBeNull();
  });

  it('sends no visit for a test link an AI assistant opened, and leaves a real journey’s id alone', () => {
    const journey = realJourney();
    const page = run({ referrer: 'https://chatgpt.com/', stored: journey });
    page.window.ansvisor('conversion', { type: 'signup' });
    expect(page.beacons).toEqual([
      expect.objectContaining({ k: 'cv', test: 1, f: expect.objectContaining({ s: 'test' }) }),
    ]);
    expect(page.beacons[0].id).not.toBe(journey.id);
    // The 30-day id is neither used, changed nor deleted.
    expect(page.stored).toEqual(journey);
  });

  it('waits for the visitor’s consent as ever, and a refusal deletes the test’s state', () => {
    const page = run({ consent: null });
    page.window.ansvisor('conversion', { type: 'demo' });
    expect(page.beacons).toEqual([]);
    expect(page.session).toBeNull();

    page.window.ansvisor('consent', 'granted');
    expect(page.session).not.toBeNull();
    expect(page.beacons).toEqual([expect.objectContaining({ k: 'cv', g: 'demo', test: 1 })]);

    page.window.ansvisor('consent', 'denied');
    expect(page.session).toBeNull();
    page.window.ansvisor('conversion', { type: 'demo' });
    expect(page.beacons).toHaveLength(1);
    expect(page.stored).toBeNull();
  });

  it('follows Google Consent Mode for a test too', () => {
    const dataLayer = [['consent', 'default', { analytics_storage: 'denied' }]];
    const page = run({ dataLayer });
    page.window.ansvisor('conversion', { type: 'demo' });
    expect(page.beacons).toEqual([]);
    dataLayer.push(['consent', 'update', { analytics_storage: 'granted' }]);
    expect(page.beacons).toEqual([expect.objectContaining({ k: 'cv', test: 1 })]);
    expect(page.session).not.toBeNull();
    expect(page.stored).toBeNull();
  });

  it('goes on through the tab’s session on later pages, without the link', () => {
    const session = {
      id: 'ansvisor-test-abc12345',
      f: { s: 'test', u: 'https://acme.example/pricing', at: Date.now() - 60_000 },
    };
    // The test's state says the visitor agreed on its first page.
    const page = run({ search: '', path: '/contact', consent: null, session });
    page.window.ansvisor('conversion', { type: 'booking' });
    expect(page.beacons).toEqual([
      { k: 'pv', id: session.id, f: session.f, u: 'https://acme.example/contact', test: 1 },
      expect.objectContaining({ k: 'cv', g: 'booking', id: session.id, test: 1 }),
    ]);
    expect(page.stored).toBeNull();
  });

  it('is an ordinary page without the tag with conversions, or without the link', () => {
    // An older tag (no data-c): nothing for other traffic, a plain visit for AI traffic.
    expect(run({ installed: false }).beacons).toEqual([]);
    const ai = run({ installed: false, referrer: 'https://chatgpt.com/' });
    expect(ai.beacons).toHaveLength(1);
    expect(ai.beacons[0]).toMatchObject({ s: 'chatgpt.com' });
    expect(ai.beacons[0]).not.toHaveProperty('test');
    // A tag with conversions on a page without the link: as before.
    const plain = run({ search: '?ansvisor_test=0' });
    plain.window.ansvisor('conversion', { type: 'demo' });
    expect(plain.beacons).toEqual([]);
    expect(plain.session).toBeNull();
  });

  it('still runs where sessionStorage throws: the test lasts the page', () => {
    const page = run({ sessionThrows: true });
    page.window.ansvisor('conversion', { type: 'demo' });
    expect(page.beacons).toEqual([expect.objectContaining({ k: 'cv', test: 1 })]);
    expect(page.stored).toBeNull();
  });

  it('sends what the server takes as a test, never as a journey’s row', () => {
    const page = run({ path: '/demo' });
    page.window.ansvisor('conversion', { type: 'demo' });
    page.history.pushState({}, '', '/thanks');
    const [conversion, pageview] = page.beacons;
    expect(eventRow('b1', conversion)).toBeNull();
    expect(eventRow('b1', pageview)).toBeNull();
    expect(testEvent(conversion)).toEqual({ kind: 'conversion', goal: 'demo', path: '/demo' });
    expect(testEvent(pageview)).toEqual({ kind: 'page', goal: null, path: '/thanks' });
  });
});
