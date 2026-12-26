import { auditContextOf } from '../../server/src/lib/audit/html-context.js';
import { runSignals } from '../../server/src/lib/audit/engine.js';
import { scoreAudit } from '../../server/src/lib/audit/scorer.js';
import { RUBRIC_VERSION, signalsByKey } from '../../server/src/lib/audit/rubric.js';

/**
 * Evaluate supplied HTML only. No remote probes, credentials or browser.
 * `rawHtml`, when given, is the page as served before any JavaScript runs
 * (the browser extension reads it), so `html` stands for the rendered page
 * and the no-JavaScript check can compare the two.
 */
export async function auditHtml({ url, html, robotsTxt = null, llmsTxt, rawHtml }) {
  if (typeof html !== 'string') throw new TypeError('Expected html to be a string');
  if (rawHtml !== undefined && rawHtml !== null && typeof rawHtml !== 'string')
    throw new TypeError('Expected rawHtml to be a string');
  const page = new URL(url);
  if (!['http:', 'https:'].includes(page.protocol))
    throw new TypeError('Expected an http or https URL');
  const context = auditContextOf({ url: page.href, html, statusCode: 200, robotsTxt, llmsTxt });
  if (typeof rawHtml === 'string') context.rawPage = { html: rawHtml, from: 'no-js-fetch' };
  const results = await runSignals(context);
  const byKey = new Map(results.map((result) => [result.key, result]));
  const signals = Object.values(signalsByKey).map(({ key, label }) => {
    const result = byKey.get(key);
    if (!result)
      return {
        key,
        label,
        status: 'na',
        score: null,
        evidence: {
          note:
            key === 'brand-entity' ? 'Requires a Wikidata lookup' : 'Requires a model assessment',
        },
      };
    if (key === 'llms-txt-presence' && llmsTxt === undefined)
      return {
        key,
        label,
        status: 'na',
        score: null,
        evidence: { note: 'No llms.txt was supplied for this offline audit.' },
      };
    if (result.status === 'na' && key === 'no-js-content' && typeof rawHtml !== 'string')
      return {
        ...result,
        label,
        evidence: { ...result.evidence, note: 'Requires a live crawler response' },
      };
    if (key === 'canonical' || key === 'ai-bot-access') {
      const note =
        key === 'canonical'
          ? 'HTML tag only. The target was not requested.'
          : 'Robots rules only. No live bot probes.';
      return { ...result, label, evidence: { ...result.evidence, note } };
    }
    return { ...result, label };
  });
  return { url: page.href, rubricVersion: RUBRIC_VERSION, ...scoreAudit(signals), signals };
}
