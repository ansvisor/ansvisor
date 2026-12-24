/**
 * Turns an audit report (packages/audit auditHtml, the Site Audit rules run on
 * the open page) into what the popup shows: the score's band, the categories
 * in Site Audit's order, and the checks to fix with a one-line fix each.
 *
 * Pure: no DOM, no chrome.* and no request, so
 * server/src/lib/browser-extension.test.js runs it on the server's own
 * results. Text that isn't the rubric's comes back as a message id with its
 * substitutions; popup.js reads it from _locales.
 */
/* global self */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.AnsvisorReport = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  /** Site Audit's category order (web/src/components/audit/audit-report.tsx CATEGORY_META). */
  const CATEGORY_ORDER = ['structure', 'content', 'authority', 'eeat', 'trust'];

  /** The notes auditHtml gives a check it can't run without a model or Wikidata. */
  const FULL_AUDIT_NOTES = new Set(['Requires a model assessment', 'Requires a Wikidata lookup']);

  /** A score out of 100, rounded as Site Audit shows it; null for none. */
  function pct(score) {
    return typeof score === 'number' ? Math.round(score * 100) : null;
  }

  /** Site Audit's bands (audit-report.tsx scoreBand): Good from 70, Needs work from 40. */
  function band(score) {
    const shown = pct(score);
    if (shown === null) return null;
    if (shown >= 70) return 'good';
    if (shown >= 40) return 'needsWork';
    return 'poor';
  }

  /** The first sentence of the rubric's how-to-fix, as the one-line fix. */
  function firstSentence(text) {
    const value = String(text ?? '').trim();
    const end = value.search(/[.!?](\s|$)/);
    return end === -1 ? value : value.slice(0, end + 1);
  }

  /**
   * A fix line built from what the check found, where it says more than the
   * rubric's general advice; null otherwise.
   *
   * @returns {{ id: string, subs: string[] } | null}
   */
  function detail(signal) {
    const evidence = signal.evidence ?? {};
    switch (signal.key) {
      case 'ai-bot-access': {
        const blocked = blockedBots(signal);
        return blocked.length ? { id: 'fixBotsBlocked', subs: [blocked.join(', ')] } : null;
      }
      case 'no-js-content':
        return typeof evidence.hiddenPercent === 'number'
          ? { id: 'fixNoJs', subs: [String(evidence.hiddenPercent)] }
          : null;
      case 'open-graph':
        return Array.isArray(evidence.missing) && evidence.missing.length
          ? { id: 'fixMissingTags', subs: [evidence.missing.join(', ')] }
          : null;
      case 'meta-description':
        return evidence.length === 0 ? { id: 'fixMetaDescriptionMissing', subs: [] } : null;
      case 'canonical':
        return evidence.canonical === null ? { id: 'fixCanonicalMissing', subs: [] } : null;
      case 'json-ld-presence':
        return evidence.blockCount === 0 ? { id: 'fixJsonLdMissing', subs: [] } : null;
      default:
        return null;
    }
  }

  /** The AI crawlers robots.txt shuts out, by name. */
  function blockedBots(signal) {
    const bots = signal.evidence?.bots;
    if (!Array.isArray(bots)) return [];
    return bots.filter((bot) => bot.robots === 'blocked').map((bot) => bot.name);
  }

  /**
   * @param {{ totalScore: number|null, categoryScores: Record<string, { score: number|null }>,
   *   signals: { key: string, label: string, status: string, score: number|null, evidence?: object }[] }} report
   * @param {Record<string, { category: string, howToFix?: string }>} rubric signalsByKey
   */
  function summarize(report, rubric) {
    const counts = { pass: 0, warn: 0, fail: 0 };
    const fullAudit = [];
    const byCategory = new Map(CATEGORY_ORDER.map((key) => [key, []]));
    const passed = [];

    for (const signal of report.signals) {
      if (signal.status === 'na') {
        if (FULL_AUDIT_NOTES.has(signal.evidence?.note)) fullAudit.push(signal.label);
        continue;
      }
      if (signal.status in counts) counts[signal.status] += 1;
      if (signal.status === 'pass') {
        passed.push(signal.label);
        continue;
      }
      const meta = rubric[signal.key] ?? {};
      const list = byCategory.get(meta.category);
      if (!list) continue;
      list.push({
        key: signal.key,
        label: signal.label,
        status: signal.status,
        fix: firstSentence(meta.howToFix),
        detail: detail(signal),
        bots: signal.key === 'ai-bot-access' ? blockedBots(signal) : [],
      });
    }

    const rank = { fail: 0, warn: 1 };
    const categories = CATEGORY_ORDER.map((key) => {
      const score = report.categoryScores?.[key]?.score ?? null;
      const issues = byCategory.get(key).sort((a, b) => rank[a.status] - rank[b.status]);
      return { key, score: pct(score), band: band(score), issues };
    });

    return {
      score: pct(report.totalScore),
      band: band(report.totalScore),
      counts,
      applied: counts.pass + counts.warn + counts.fail,
      categories,
      passed,
      fullAudit,
    };
  }

  return { CATEGORY_ORDER, band, pct, firstSentence, summarize };
});
