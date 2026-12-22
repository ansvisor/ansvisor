/*
 * Ansvisor plan facts for the marketing site (development plan, job 1).
 *
 * Fills every element with a data-plan-fact attribute from the app's
 * GET /api/public/plans, so a price, a prompt count or an engine list is
 * written once, in the app's config/plans.ts. Add to a page:
 *
 *   <script src="https://app.ansvisor.com/plan-facts.js" defer></script>
 *   Growth tracks <span data-plan-fact="plans.growth.engineCount">5</span> engines
 *   for <span data-plan-fact="plans.growth.priceMonthly" data-plan-format="usd">$249</span> a month.
 *
 * - data-plan-fact: a path in the JSON, such as plans.starter.priceMonthly,
 *   plans.growth.engines, trial.days or enginesAvailableCount.
 * - data-plan-format (optional): "usd" writes a number as dollars ($1,999);
 *   "count" writes a list's length. A number is written in the page's
 *   language; a list as "A, B and C".
 * - data-plan-locale (optional): the language to write in; else the page's
 *   <html lang>, else English.
 *
 * The text already in an element stays when the facts can't be read, or the
 * path names nothing: keep it right, as the fallback.
 */
(function () {
  'use strict';
  var script = document.currentScript;
  var origin = script && script.src ? new URL(script.src).origin : 'https://app.ansvisor.com';

  function at(facts, path) {
    return path.split('.').reduce(function (value, key) {
      return value === null || value === undefined ? undefined : value[key];
    }, facts);
  }

  function write(value, format, locale) {
    if (Array.isArray(value)) {
      if (format === 'count') return new Intl.NumberFormat(locale).format(value.length);
      return new Intl.ListFormat(locale, { style: 'long', type: 'conjunction' }).format(
        value.map(String),
      );
    }
    if (typeof value === 'number') {
      if (format === 'usd') {
        return new Intl.NumberFormat(locale, {
          style: 'currency',
          currency: 'USD',
          maximumFractionDigits: value % 1 === 0 ? 0 : 2,
        }).format(value);
      }
      return new Intl.NumberFormat(locale).format(value);
    }
    if (typeof value === 'string') return value;
    return null;
  }

  function fill(facts) {
    var lang = document.documentElement.getAttribute('lang') || 'en';
    var elements = document.querySelectorAll('[data-plan-fact]');
    for (var i = 0; i < elements.length; i++) {
      var element = elements[i];
      var value = at(facts, element.getAttribute('data-plan-fact') || '');
      if (value === undefined || value === null) continue;
      var locale = element.getAttribute('data-plan-locale') || lang;
      var text;
      try {
        text = write(value, element.getAttribute('data-plan-format'), locale);
      } catch {
        // A language Intl can't write in: English.
        text = write(value, element.getAttribute('data-plan-format'), 'en');
      }
      if (text !== null) element.textContent = text;
    }
  }

  function load() {
    fetch(origin + '/api/public/plans', { credentials: 'omit' })
      .then(function (response) {
        return response.ok ? response.json() : null;
      })
      .then(function (facts) {
        if (facts) fill(facts);
      })
      .catch(function () {
        // The page keeps its own text.
      });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', load);
  else load();
})();
