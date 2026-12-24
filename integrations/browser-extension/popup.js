/**
 * The popup: checks the open tab's AI readiness with Site Audit's rules
 * (audit.js) and, with an Ansvisor API key, shows the brand's visibility.
 *
 * - The page is read only when the person clicks the icon (activeTab), and
 *   its content never leaves the browser.
 * - Without a key no request goes anywhere but the page's own site (the page
 *   as served, robots.txt, llms.txt: read-page.js).
 * - With a key, the key goes only to the server set in Settings, in the
 *   Authorization header, and the host permission asked is for that server
 *   only.
 */
/* global chrome, AnsvisorAudit, AnsvisorReport, AnsvisorVisibility, AnsvisorReadPage */
'use strict';

const { auditHtml, signalsByKey } = AnsvisorAudit;
const Report = AnsvisorReport;
const Vis = AnsvisorVisibility;
const { readPage, checkable } = AnsvisorReadPage;

const DEFAULTS = {
  apiKey: '',
  baseUrl: Vis.DEFAULT_BASE,
  brandId: 'auto',
  showBadge: true,
  brandByHost: {},
};
/** How long the brand's figures are kept for the browser session. */
const CACHE_MS = 60 * 60 * 1000;
const API_KEY_PREFIX = 'ans_';
/** Issues shown per category before "Show more"; the worst come first. */
const SHOWN_ISSUES = 3;

const state = {
  view: 'page',
  tabId: null,
  url: '',
  host: '',
  settings: { ...DEFAULTS },
  page: { status: 'loading' },
  brand: { status: 'idle' },
  form: { message: null, tone: null, busy: false },
};

// ---- Small helpers ----

/** A message from _locales; the id itself if it's missing. */
function t(id, ...subs) {
  return chrome.i18n.getMessage(id, subs.map(String)) || id;
}

/** Builds an element. Text always goes in as text, never as HTML. */
function h(tag, props, ...children) {
  const el = document.createElement(tag);
  for (const [key, value] of Object.entries(props ?? {})) {
    if (value === undefined || value === null || value === false) continue;
    if (key === 'class') el.className = value;
    else if (key.startsWith('on')) el.addEventListener(key.slice(2), value);
    else if (key in el && key !== 'list') el[key] = value;
    else el.setAttribute(key, value === true ? '' : value);
  }
  for (const child of children.flat(Infinity)) {
    if (child === null || child === undefined || child === false) continue;
    el.append(child instanceof Node ? child : document.createTextNode(String(child)));
  }
  return el;
}

const SVG_NS = 'http://www.w3.org/2000/svg';
const ICON_PATHS = {
  fail: ['M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20z', 'm15 9-6 6', 'm9 9 6 6'],
  warn: [
    'm21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3Z',
    'M12 9v4',
    'M12 17h.01',
  ],
  pass: ['M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20z', 'm9 12 2 2 4-4'],
  gear: [
    'M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z',
    'M15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0z',
  ],
  back: ['m15 18-6-6 6-6'],
  shield: [
    'M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z',
  ],
  ban: ['M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20z', 'm4.9 4.9 14.2 14.2'],
  external: [
    'M15 3h6v6',
    'M10 14 21 3',
    'M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6',
  ],
};

function icon(name, cls = 'icon') {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('class', cls);
  svg.setAttribute('aria-hidden', 'true');
  for (const d of ICON_PATHS[name]) {
    const path = document.createElementNS(SVG_NS, 'path');
    path.setAttribute('d', d);
    svg.append(path);
  }
  return svg;
}

function ring(score, band) {
  const r = 52;
  const circ = 2 * Math.PI * r;
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 120 120');
  svg.setAttribute('aria-hidden', 'true');
  for (const [cls, dash] of [
    ['ring-track', null],
    [`ring-value${band === 'poor' ? ' is-poor' : ''}`, ((score ?? 0) / 100) * circ],
  ]) {
    const c = document.createElementNS(SVG_NS, 'circle');
    c.setAttribute('cx', '60');
    c.setAttribute('cy', '60');
    c.setAttribute('r', String(r));
    c.setAttribute('class', cls);
    if (dash !== null) c.setAttribute('stroke-dasharray', `${dash} ${circ}`);
    svg.append(c);
  }
  return h(
    'div',
    { class: 'ring' },
    svg,
    h('b', { class: band === 'poor' ? 'is-poor' : '' }, score ?? '—'),
  );
}

const shortUrl = (href) => {
  try {
    const url = new URL(href);
    return url.hostname.replace(/^www\./, '') + (url.pathname === '/' ? '' : url.pathname);
  } catch {
    return href;
  }
};

function signedChange(value, kind) {
  if (typeof value !== 'number' || value === 0) return null;
  const arrow = value > 0 ? '▲' : '▼';
  return t(kind === 'points' ? 'changePoints' : 'changePercent', arrow, Math.abs(value));
}

// ---- Storage ----

async function loadSettings() {
  const saved = await chrome.storage.local.get(DEFAULTS);
  state.settings = { ...DEFAULTS, ...saved };
}

async function saveSettings(patch) {
  state.settings = { ...state.settings, ...patch };
  await chrome.storage.local.set(patch);
}

/** The session cache (cleared when the browser closes), keyed by server and key. */
async function cached(name, load) {
  const scope = `${state.settings.baseUrl}|${state.settings.apiKey.slice(-6)}|${name}`;
  const box = await chrome.storage.session.get(scope);
  const hit = box[scope];
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.data;
  const data = await load();
  await chrome.storage.session.set({ [scope]: { at: Date.now(), data } });
  return data;
}

// ---- Page check ----

async function setBadge(summary) {
  if (state.tabId === null) return;
  const text = state.settings.showBadge && summary?.score != null ? String(summary.score) : '';
  await chrome.action.setBadgeText({ tabId: state.tabId, text });
  if (text) {
    await chrome.action.setBadgeBackgroundColor({
      tabId: state.tabId,
      color: summary.band === 'poor' ? '#d4183d' : '#1c1a17',
    });
    await chrome.action.setBadgeTextColor?.({ tabId: state.tabId, color: '#ffffff' });
  }
}

async function checkPage() {
  if (!checkable(state.url)) {
    state.page = { status: 'blocked' };
    return render();
  }
  let page;
  try {
    const [injection] = await chrome.scripting.executeScript({
      target: { tabId: state.tabId },
      func: readPage,
    });
    page = injection?.result;
  } catch {
    page = null;
  }
  if (!page || !/html/.test(page.contentType ?? '')) {
    state.page = { status: 'blocked' };
    return render();
  }
  if (page.rawStatus >= 400) {
    state.page = { status: 'httpError', code: page.rawStatus };
    return render();
  }
  try {
    const report = await auditHtml({
      url: page.url,
      html: page.html,
      rawHtml: page.rawHtml,
      robotsTxt: page.robotsTxt,
      llmsTxt: page.llmsTxt,
    });
    const summary = Report.summarize(report, signalsByKey);
    state.page = { status: 'ready', summary };
    await setBadge(summary);
  } catch (error) {
    console.error(error);
    state.page = { status: 'failed' };
  }
  render();
}

// ---- Brand visibility ----

class ApiError extends Error {
  constructor(status, code) {
    super(code || `HTTP ${status}`);
    this.status = status;
    this.code = code;
  }
}

async function api(path, params) {
  const { baseUrl, apiKey } = state.settings;
  let res;
  try {
    res = await fetch(Vis.apiUrl(baseUrl, path, params), {
      headers: { Authorization: `Bearer ${apiKey}`, Accept: 'application/json' },
      credentials: 'omit',
    });
  } catch {
    throw new ApiError(0, 'network');
  }
  const body = await res.json().catch(() => null);
  if (!res.ok) throw new ApiError(res.status, body?.error);
  return body;
}

async function hasServerAccess() {
  return chrome.permissions.contains({
    origins: [Vis.originPattern(state.settings.baseUrl)],
  });
}

async function loadBrands() {
  return cached('brands', async () => {
    const body = await api('brands');
    return Array.isArray(body) ? body : (body?.brands ?? []);
  });
}

function brandErrorMessage(error) {
  if (error?.status === 401) return t('errorKeyRejected');
  if (error?.status === 403) return t('errorNoAccess');
  if (error?.status === 0) return t('errorNetwork', new URL(state.settings.baseUrl).host);
  return t('errorGeneric');
}

async function loadBrand() {
  if (!state.settings.apiKey) {
    state.brand = { status: 'noKey' };
    return render();
  }
  if (!(await hasServerAccess())) {
    state.brand = { status: 'needsAccess' };
    return render();
  }
  state.brand = { ...state.brand, status: 'loading' };
  render();
  try {
    const brands = await loadBrands();
    const picked =
      state.settings.brandId !== 'auto' && brands.find((b) => b.id === state.settings.brandId);
    const { brand, matched } = picked
      ? { brand: picked, matched: false }
      : Vis.brandForHost(brands, state.host, state.settings.brandByHost);
    if (!brand) {
      state.brand = { status: 'noBrands' };
      return render();
    }
    const raw = await cached(`brand:${brand.id}`, async () => {
      const { current, previous } = Vis.windows();
      const id = { brand_id: brand.id };
      const [now, before, comparison, citations] = await Promise.all([
        api('visibility-summary', { ...id, date_from: current.from, date_to: current.to }),
        api('visibility-summary', { ...id, date_from: previous.from, date_to: previous.to }),
        api('competitor-comparison', { ...id, date_from: current.from, date_to: current.to }),
        api('citations', {
          ...id,
          date_from: current.from,
          date_to: current.to,
          source_filter: 'owned',
          limit: 200,
        }).catch(() => null),
      ]);
      return { current: now, previous: before, comparison, citations };
    });
    state.brand = {
      status: 'ready',
      brands,
      brand,
      matched,
      data: Vis.summarize({ ...raw, pageUrl: state.url }),
    };
  } catch (error) {
    state.brand = { status: 'error', message: brandErrorMessage(error) };
  }
  render();
}

async function pickBrand(id) {
  const brandByHost = { ...state.settings.brandByHost, [state.host]: id };
  await saveSettings({ brandByHost });
  await loadBrand();
}

async function grantAccess() {
  const granted = await chrome.permissions.request({
    origins: [Vis.originPattern(state.settings.baseUrl)],
  });
  if (granted) await loadBrand();
}

function openTab(url) {
  chrome.tabs.create({ url });
  window.close();
}

// ---- Settings ----

async function saveForm(event) {
  event.preventDefault();
  const form = event.currentTarget;
  const typed = form.elements.apiKey.value.trim().replace(/^Bearer\s+/i, '');
  const apiKey = typed || state.settings.apiKey;
  const server = form.elements.server.value;
  const base = Vis.normalizeBase(
    server === 'cloud' ? Vis.DEFAULT_BASE : form.elements.ownServer.value,
  );
  const showBadge = form.elements.showBadge.checked;
  const brandId = form.elements.brandId?.value ?? state.settings.brandId;

  const fail = (message) => {
    state.form = { message, tone: 'error', busy: false };
    render();
  };
  if (!base) return fail(t('errorServer'));
  if (apiKey && !apiKey.startsWith(API_KEY_PREFIX)) return fail(t('errorKeyFormat'));
  if (!apiKey) {
    await saveSettings({ showBadge });
    await setBadge(state.page.summary);
    state.form = { message: t('saved'), tone: 'ok', busy: false };
    return render();
  }

  // Asked first, while the click still counts as the person's gesture.
  const granted = await chrome.permissions.request({ origins: [Vis.originPattern(base)] });
  if (!granted) return fail(t('errorPermission', new URL(base).host));
  state.form = { message: t('checkingKey'), tone: null, busy: true };
  render();

  const previous = state.settings;
  state.settings = { ...previous, apiKey, baseUrl: base };
  try {
    const body = await api('brands');
    const brands = Array.isArray(body) ? body : (body?.brands ?? []);
    if (previous.baseUrl !== base && previous.apiKey) {
      await chrome.permissions.remove({ origins: [Vis.originPattern(previous.baseUrl)] });
    }
    await saveSettings({ apiKey, baseUrl: base, showBadge, brandId });
    await chrome.storage.session.clear();
    await setBadge(state.page.summary);
    state.form = { message: t('connected', brands.length), tone: 'ok', busy: false };
    state.brand = { status: 'idle', brands };
  } catch (error) {
    state.settings = previous;
    return fail(brandErrorMessage(error));
  }
  render();
}

async function removeKey() {
  const { baseUrl } = state.settings;
  await chrome.storage.local.remove(['apiKey', 'brandId', 'brandByHost']);
  await chrome.storage.session.clear();
  await chrome.permissions.remove({ origins: [Vis.originPattern(baseUrl)] }).catch(() => {});
  state.settings = { ...state.settings, apiKey: '', brandId: 'auto', brandByHost: {} };
  state.brand = { status: 'noKey' };
  state.form = { message: t('keyRemoved'), tone: 'ok', busy: false };
  render();
}

// ---- Views ----

function header() {
  if (state.view === 'settings') {
    return h(
      'header',
      { class: 'hd' },
      h(
        'button',
        { class: 'iconbtn', title: t('back'), 'aria-label': t('back'), onclick: () => go('page') },
        icon('back'),
      ),
      h('span', { class: 'name' }, t('settings')),
    );
  }
  return h(
    'header',
    { class: 'hd' },
    h('img', { class: 'logo', src: 'icons/icon-32.png', alt: '' }),
    h('span', { class: 'name' }, 'Ansvisor'),
    h('span', { class: 'host', title: state.url }, shortUrl(state.url)),
    h(
      'button',
      {
        class: 'iconbtn',
        title: t('settings'),
        'aria-label': t('settings'),
        onclick: () => go('settings'),
      },
      icon('gear'),
    ),
  );
}

function tabs() {
  const score = state.page.summary?.score;
  const tab = (id, label) =>
    h(
      'button',
      {
        class: state.view === id ? 'on' : '',
        role: 'tab',
        'aria-selected': String(state.view === id),
        onclick: () => go(id),
      },
      label,
    );
  return h(
    'div',
    { class: 'seg', role: 'tablist' },
    tab('page', state.view === 'brand' && score != null ? t('tabPageScore', score) : t('tabPage')),
    tab('brand', t('tabBrand')),
  );
}

function footer(text) {
  return h('footer', { class: 'foot' }, icon('shield', 'icon sm'), text);
}

function connectCallout() {
  return h(
    'div',
    { class: 'callout' },
    h('div', { class: 't' }, t('connectTitle')),
    h('div', { class: 'd' }, t('connectBody')),
    h('button', { class: 'btn', onclick: () => go('settings') }, t('addKey')),
  );
}

function checkRow(issue) {
  const detail = issue.detail ? t(issue.detail.id, ...issue.detail.subs) : issue.fix;
  return h(
    'div',
    { class: 'check' },
    icon(issue.status, `icon st is-${issue.status}`),
    h(
      'div',
      null,
      h('div', { class: 'nm' }, issue.label),
      h('div', { class: 'fx' }, detail),
      issue.bots.length
        ? h(
            'div',
            { class: 'bots' },
            issue.bots.map((bot) => h('span', { class: 'bot no' }, `${bot} ✕`)),
          )
        : null,
    ),
  );
}

const CATEGORY_LABEL = {
  structure: 'catStructure',
  content: 'catContent',
  authority: 'catAuthority',
  eeat: 'catEeat',
  trust: 'catTrust',
};

function pageView() {
  const { status } = state.page;
  if (status === 'loading') {
    return h(
      'div',
      { class: 'body' },
      h(
        'div',
        { class: 'scorebox' },
        h('div', { class: 'spin', role: 'progressbar', 'aria-label': t('checking') }),
        h(
          'div',
          null,
          h('div', { class: 'band' }, t('checking')),
          h('div', { class: 'sub' }, t('checkingBody')),
        ),
      ),
      [90, 75, 82, 60].map((w) => h('div', { class: 'sk', style: `width:${w}%` })),
    );
  }
  if (status === 'blocked' || status === 'httpError' || status === 'failed') {
    const body =
      status === 'blocked'
        ? t('blockedBody')
        : status === 'httpError'
          ? t('httpErrorBody', state.page.code)
          : t('failedBody');
    return h(
      'div',
      { class: 'empty' },
      h('div', { class: 'ic' }, icon('ban')),
      h(
        'div',
        { class: 't' },
        t({ blocked: 'blockedTitle', httpError: 'httpErrorTitle' }[status] ?? 'errorTitle'),
      ),
      h('div', { class: 'd' }, body),
      h('button', { class: 'btn ghost', onclick: () => go('brand') }, t('seeBrand')),
    );
  }

  const s = state.page.summary;
  const bandLabel = { good: t('bandGood'), needsWork: t('bandNeedsWork'), poor: t('bandPoor') };
  const withIssues = s.categories.filter((c) => c.issues.length);
  return h(
    'div',
    { class: 'body' },
    h(
      'div',
      { class: 'scorebox' },
      ring(s.score, s.band),
      h(
        'div',
        null,
        h('div', { class: 'band' }, s.band ? bandLabel[s.band] : t('noScore')),
        h('div', { class: 'sub' }, t('scoreSub', s.applied)),
        h(
          'div',
          { class: 'pills' },
          h(
            'span',
            { class: 'pill pass' },
            icon('pass', 'icon xs'),
            t('countPassed', s.counts.pass),
          ),
          h(
            'span',
            { class: 'pill warn' },
            icon('warn', 'icon xs'),
            t('countWarnings', s.counts.warn),
          ),
          h(
            'span',
            { class: 'pill fail' },
            icon('fail', 'icon xs'),
            t('countFailed', s.counts.fail),
          ),
        ),
      ),
    ),
    h(
      'div',
      { class: 'bars' },
      s.categories.map((c) => [
        h('span', null, t(CATEGORY_LABEL[c.key])),
        h(
          'div',
          { class: 'track' },
          h('i', { class: c.band === 'poor' ? 'is-poor' : '', style: `width:${c.score ?? 0}%` }),
        ),
        h('span', { class: 'v' }, c.score === null ? t('na') : `${c.score}/100`),
      ]),
    ),
    withIssues.map((c) =>
      h(
        'section',
        { class: 'sect' },
        h('h4', null, t(CATEGORY_LABEL[c.key]), h('span', null, t('toFix', c.issues.length))),
        c.issues.slice(0, SHOWN_ISSUES).map(checkRow),
        c.issues.length > SHOWN_ISSUES
          ? h(
              'details',
              { class: 'more-issues' },
              h('summary', null, t('moreIssues', c.issues.length - SHOWN_ISSUES)),
              c.issues.slice(SHOWN_ISSUES).map(checkRow),
            )
          : null,
      ),
    ),
    s.passed.length
      ? h(
          'details',
          { class: 'sect more' },
          h('summary', null, t('passedList', s.passed.length)),
          h('p', { class: 'list' }, s.passed.join(' · ')),
        )
      : null,
    s.fullAudit.length
      ? h(
          'details',
          { class: 'sect more' },
          h('summary', null, t('fullAuditList', s.fullAudit.length)),
          h('p', { class: 'list' }, s.fullAudit.join(' · ')),
          h(
            'a',
            {
              href: '#',
              class: 'link',
              onclick: (e) => {
                e.preventDefault();
                openTab(`${state.settings.baseUrl}/dashboard/audit`);
              },
            },
            t('runFullAudit'),
            icon('external', 'icon xs'),
          ),
        )
      : null,
    state.settings.apiKey ? null : connectCallout(),
  );
}

/** A figure with its change; kind "none" for one read for this period only. */
function kpi(label, value, change, kind, suffix = '') {
  const text = kind === 'none' ? t('thisPeriod') : (signedChange(change, kind) ?? t('noChange'));
  const tone =
    kind === 'none' || typeof change !== 'number' || change === 0
      ? ' flat'
      : change < 0
        ? ' down'
        : '';
  return h(
    'div',
    { class: `kpi${tone}` },
    h('div', { class: 'l' }, label),
    h('div', { class: 'n' }, value === null ? '—' : `${value.toLocaleString('en')}${suffix}`),
    h('div', { class: 'c' }, text),
  );
}

function brandView() {
  const b = state.brand;
  if (b.status === 'noKey') return h('div', { class: 'body' }, connectCallout());
  if (b.status === 'idle' || b.status === 'loading') {
    return h(
      'div',
      { class: 'body center' },
      h('div', { class: 'spin small', role: 'progressbar' }),
    );
  }
  if (b.status === 'needsAccess') {
    return h(
      'div',
      { class: 'empty' },
      h('div', { class: 't' }, t('needsAccessTitle')),
      h('div', { class: 'd' }, t('needsAccessBody', new URL(state.settings.baseUrl).host)),
      h('button', { class: 'btn', onclick: grantAccess }, t('allowAccess')),
    );
  }
  if (b.status === 'noBrands' || b.status === 'error') {
    return h(
      'div',
      { class: 'empty' },
      h('div', { class: 't' }, t('errorTitle')),
      h('div', { class: 'd' }, b.status === 'noBrands' ? t('noBrands') : b.message),
      h('button', { class: 'btn ghost', onclick: () => go('settings') }, t('openSettings')),
    );
  }

  const d = b.data;
  const select = h(
    'select',
    {
      class: 'select',
      'aria-label': t('brand'),
      onchange: (e) => pickBrand(e.target.value),
    },
    b.brands.map((brand) =>
      h('option', { value: brand.id, selected: brand.id === b.brand.id }, brand.name),
    ),
  );
  return h(
    'div',
    { class: 'body' },
    h(
      'div',
      { class: 'brandrow' },
      select,
      b.matched ? h('span', { class: 'sub' }, t('matchesSite')) : null,
    ),
    h('div', { class: 'sub period' }, t('period')),
    h(
      'div',
      { class: 'kpis' },
      kpi(
        t('kpiVisibility'),
        d.visibility.value === null ? null : Math.round(d.visibility.value),
        d.visibility.change,
        'points',
        '%',
      ),
      kpi(t('kpiMentions'), d.mentions.value, d.mentions.change, 'percent'),
      kpi(t('kpiCitations'), d.citations.value, d.citations.change, 'percent'),
      kpi(
        t('kpiShareOfVoice'),
        d.shareOfVoice === null ? null : Math.round(d.shareOfVoice),
        null,
        'none',
        '%',
      ),
    ),
    d.page
      ? h(
          'div',
          { class: 'cited' },
          h('div', { class: 'big' }, `${d.page.citations}×`),
          h(
            'div',
            null,
            h('div', { class: 'nm' }, t('pageCited')),
            h('div', { class: 'sub' }, t('pageCitedBody', d.page.answers)),
          ),
        )
      : null,
    d.rivals.length
      ? h(
          'section',
          { class: 'sect' },
          h('h4', null, t('rivalsTitle'), h('span', null, t('kpiVisibility'))),
          d.rivals.map((row) =>
            h(
              'div',
              { class: `rival${row.you ? ' me' : ''}` },
              h('span', { class: 'rk' }, row.rank),
              h('span', { class: 'rn' }, row.you ? t('you', row.name) : row.name),
              h('div', { class: 'track' }, h('i', { style: `width:${Math.min(100, row.score)}%` })),
              h('span', { class: 'v' }, `${Math.round(row.score)}%`),
            ),
          ),
        )
      : null,
    h(
      'button',
      { class: 'btn full', onclick: () => openTab(`${state.settings.baseUrl}/dashboard`) },
      t('openInAnsvisor'),
      icon('external', 'icon xs'),
    ),
  );
}

function settingsView() {
  const s = state.settings;
  const cloud = s.baseUrl === Vis.DEFAULT_BASE;
  const brands = state.brand.brands ?? [];
  const own = h('input', {
    class: 'input',
    name: 'ownServer',
    type: 'url',
    placeholder: 'https://ansvisor.example.com',
    value: cloud ? '' : s.baseUrl,
    hidden: cloud,
    'aria-label': t('ownServer'),
  });
  const form = h(
    'form',
    { class: 'body', onsubmit: saveForm },
    h('label', { class: 'f', for: 'apiKey' }, t('apiKey')),
    h('input', {
      class: 'input mono',
      id: 'apiKey',
      name: 'apiKey',
      type: 'password',
      autocomplete: 'off',
      spellcheck: false,
      placeholder: s.apiKey ? t('savedKey', s.apiKey.slice(-4)) : 'ans_…',
    }),
    h('div', { class: 'hint' }, t('apiKeyHint')),
    h('label', { class: 'f', for: 'server' }, t('server')),
    h(
      'select',
      {
        class: 'select',
        id: 'server',
        name: 'server',
        onchange: (e) => {
          own.hidden = e.target.value === 'cloud';
        },
      },
      h('option', { value: 'cloud', selected: cloud }, 'app.ansvisor.com'),
      h('option', { value: 'own', selected: !cloud }, t('ownServer')),
    ),
    own,
    h('div', { class: 'hint' }, t('serverHint')),
    s.apiKey && brands.length
      ? [
          h('label', { class: 'f', for: 'brandId' }, t('defaultBrand')),
          h(
            'select',
            { class: 'select', id: 'brandId', name: 'brandId' },
            h('option', { value: 'auto', selected: s.brandId === 'auto' }, t('brandAuto')),
            brands.map((b) => h('option', { value: b.id, selected: s.brandId === b.id }, b.name)),
          ),
        ]
      : null,
    h(
      'label',
      { class: 'toggle' },
      h('input', { type: 'checkbox', name: 'showBadge', checked: s.showBadge }),
      t('showBadge'),
    ),
    state.form.message
      ? h(
          'div',
          { class: `formmsg${state.form.tone ? ` is-${state.form.tone}` : ''}`, role: 'status' },
          state.form.message,
        )
      : null,
    h(
      'div',
      { class: 'actions' },
      h('button', { class: 'btn', type: 'submit', disabled: state.form.busy }, t('save')),
      s.apiKey
        ? h('button', { class: 'btn ghost', type: 'button', onclick: removeKey }, t('removeKey'))
        : null,
      h(
        'a',
        {
          href: '#',
          class: 'link',
          onclick: (e) => {
            e.preventDefault();
            openTab(`${s.baseUrl}/dashboard/settings/api-keys`);
          },
        },
        t('createKey'),
      ),
    ),
  );
  return form;
}

function render() {
  const app = document.getElementById('app');
  const parts = [header()];
  if (state.view === 'settings') {
    parts.push(settingsView(), footer(t('footerKey')));
  } else {
    parts.push(tabs());
    parts.push(state.view === 'brand' ? brandView() : pageView());
    const sendsKey = state.view === 'brand' && state.settings.apiKey;
    parts.push(
      footer(sendsKey ? t('footerBrand', new URL(state.settings.baseUrl).host) : t('footerLocal')),
    );
  }
  app.replaceChildren(...parts);
}

function go(view) {
  state.view = view;
  state.form = { message: null, tone: null, busy: false };
  if (view === 'brand' && state.brand.status === 'idle') loadBrand();
  else if (view === 'settings' && state.settings.apiKey && !state.brand.brands) {
    hasServerAccess().then(async (ok) => {
      if (!ok) return;
      try {
        state.brand = { ...state.brand, brands: await loadBrands() };
        if (state.view === 'settings') render();
      } catch {
        // The settings work without the brand list.
      }
    });
  }
  render();
}

async function init() {
  await loadSettings();
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  state.tabId = tab?.id ?? null;
  state.url = tab?.url ?? '';
  try {
    state.host = new URL(state.url).hostname;
  } catch {
    state.host = '';
  }
  if (!state.settings.apiKey) state.brand = { status: 'noKey' };
  render();
  await checkPage();
}

init();
