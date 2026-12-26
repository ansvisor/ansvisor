/**
 * The "My brand" tab's data: which Public Metrics API calls to make
 * (docs/api-reference/metrics.mdx), and how their answers become the tab.
 *
 * Pure, like report.js: popup.js does the requests, only with a saved key,
 * only to the server the person set, and never with the open page's address
 * or content. Matching the page against the brand's cited pages happens here,
 * in the browser.
 */
/* global self */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.AnsvisorVisibility = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const DEFAULT_BASE = 'https://app.ansvisor.com';
  const DAY = 86400000;

  /** A UTC day as the API takes it. */
  const isoDay = (time) => new Date(time).toISOString().slice(0, 10);

  /** The last 30 days, today included, and the 30 before them. */
  function windows(now = Date.now()) {
    return {
      current: { from: isoDay(now - 29 * DAY), to: isoDay(now) },
      previous: { from: isoDay(now - 59 * DAY), to: isoDay(now - 30 * DAY) },
    };
  }

  /**
   * The server's origin from what the person typed: https, or http for a
   * server on this machine. Null when it isn't one.
   */
  function normalizeBase(input) {
    const value = String(input ?? '').trim();
    if (!value) return null;
    let url;
    try {
      url = new URL(/^[a-z]+:\/\//i.test(value) ? value : `https://${value}`);
    } catch {
      return null;
    }
    const local = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
    if (url.protocol !== 'https:' && !(url.protocol === 'http:' && local)) return null;
    if (url.username || url.password) return null;
    return url.origin;
  }

  /** The host permission asked for the server, and nothing wider. */
  const originPattern = (base) => `${base}/*`;

  /** A Public Metrics API URL. */
  function apiUrl(base, path, params = {}) {
    const url = new URL(`/api/v1/${path}`, base);
    for (const [key, value] of Object.entries(params)) {
      if (value !== undefined && value !== null) url.searchParams.set(key, String(value));
    }
    return url.href;
  }

  const squash = (text) =>
    String(text ?? '')
      .toLowerCase()
      .replace(/[^\p{L}\p{N}]/gu, '');

  /** "shop.trailhead-gear.co.uk" → "trailheadgear": the name part of a host. */
  function hostName(host) {
    const labels = String(host ?? '')
      .toLowerCase()
      .replace(/^www\./, '')
      .split('.')
      .filter(Boolean);
    if (labels.length <= 1) return squash(labels[0]);
    // Skip a two-letter country code and a short second level before it (co.uk, com.tr).
    let end = labels.length - 1;
    if (labels[end].length === 2 && labels[end - 1]?.length <= 3 && labels.length > 2) end -= 1;
    return squash(labels[end - 1]);
  }

  /**
   * The brand to show on a site: the one picked there before, else the one
   * whose slug or name is the site's name, else the first real brand.
   *
   * @returns {{ brand: object|null, matched: boolean }}
   */
  function brandForHost(brands, host, remembered = {}) {
    const list = Array.isArray(brands) ? brands : [];
    const saved = remembered[host] && list.find((b) => b.id === remembered[host]);
    if (saved) return { brand: saved, matched: true };
    const name = hostName(host);
    if (name.length >= 3) {
      const exact = list.find((b) => squash(b.slug) === name || squash(b.name) === name);
      if (exact) return { brand: exact, matched: true };
    }
    const real = list.filter((b) => !b.is_demo);
    return { brand: real[0] ?? list[0] ?? null, matched: false };
  }

  /** A page address compared without protocol, www, query, fragment or end slash. */
  function pageKey(href) {
    try {
      const url = new URL(href);
      const path = url.pathname.replace(/\/+$/, '');
      return `${url.hostname.replace(/^www\./, '')}${path}`.toLowerCase();
    } catch {
      return null;
    }
  }

  /** How often AI answers cited the open page, from the brand's top cited pages. */
  function pageCitations(topUrls, pageUrl) {
    const key = pageKey(pageUrl);
    if (!key || !Array.isArray(topUrls)) return null;
    const row = topUrls.find((r) => pageKey(r.url) === key);
    return row ? { citations: row.total_citations, answers: row.results_citing } : null;
  }

  const number = (value) => (typeof value === 'number' && Number.isFinite(value) ? value : null);

  /** Points for a score, a percent for a count; null when either side is missing. */
  function change(current, previous, kind) {
    const now = number(current);
    const before = number(previous);
    if (now === null || before === null) return null;
    if (kind === 'points') return Math.round(now - before);
    if (before === 0) return null;
    return Math.round(((now - before) / before) * 100);
  }

  /**
   * The tab, from the calls' answers: visibility-summary for both windows,
   * competitor-comparison and citations (owned) for the current one.
   */
  function summarize({ current, previous, comparison, citations, pageUrl }) {
    const now = current?.totals ?? {};
    const before = previous?.totals ?? {};
    const brandRow = comparison?.brand;
    const rows = [
      ...(brandRow
        ? [{ name: brandRow.name, score: number(brandRow.ai_visibility_score), you: true }]
        : []),
      ...(comparison?.competitors ?? []).map((c) => ({
        name: c.name,
        score: number(c.ai_visibility_score),
        you: false,
      })),
    ]
      .filter((row) => row.score !== null)
      .sort((a, b) => b.score - a.score);
    const top = rows.slice(0, 5);
    const youAt = rows.findIndex((row) => row.you);
    if (youAt >= 5) top[4] = rows[youAt];

    return {
      brand: current?.brand?.name ?? brandRow?.name ?? null,
      visibility: {
        value: number(now.aiVisibilityScore),
        change: change(now.aiVisibilityScore, before.aiVisibilityScore, 'points'),
      },
      mentions: {
        value: number(now.totalMentions),
        change: change(now.totalMentions, before.totalMentions, 'percent'),
      },
      citations: {
        value: number(now.totalCitations),
        change: change(now.totalCitations, before.totalCitations, 'percent'),
      },
      shareOfVoice: number(comparison?.share_of_voice?.overall_sov_pct),
      rivals: top.map((row) => ({ ...row, rank: rows.indexOf(row) + 1 })),
      page: pageCitations(citations?.top_urls, pageUrl),
    };
  }

  return {
    DEFAULT_BASE,
    windows,
    normalizeBase,
    originPattern,
    apiUrl,
    hostName,
    brandForHost,
    pageKey,
    pageCitations,
    change,
    summarize,
  };
});
