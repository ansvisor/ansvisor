/**
 * Reports routes (Simple Reports MVP).
 *
 *   POST /api/reports/summary   { brandId, snapshot, dateFrom, dateTo, template?, model? }
 *                               → { success, summary }
 *
 * Generates the AI executive summary for a report from the metric snapshot the
 * web action assembled (insights KPIs, share of voice, competitor comparison,
 * citations overview). The snapshot itself is saved to the `reports` table by
 * the Server Action — this endpoint only turns numbers into prose, following
 * the content.js brief-generation pattern (resolveModel + one LLM round-trip,
 * no retry loop: generation is user-triggered and re-runnable).
 */

import { Router } from 'express';
import { generateText } from 'ai';
import { resolveModel } from '../lib/ai-provider.js';
import { assertBrandAccess } from '../lib/access.js';
import supabaseAdmin from '../config/supabase.js';
import { namedSnapshot } from '../lib/report-summary-names.js';

const router = Router();

const SUMMARY_SYSTEM_PROMPT = `You are an AI search visibility analyst writing the executive summary of a brand's AI visibility report.

You will receive a JSON snapshot of the brand's metrics for the report period. Depending on the report's sections it may include: overall visibility KPIs (with deltas vs the previous period), a daily visibility trend, share of voice, a competitor comparison, per-topic performance, best/weakest prompts, observed query fan-outs, AI-referred traffic, AI revenue, shopping visibility, a site audit score, and a citations overview. Every delta in the snapshot compares against the previous period of equal length.

promptComparison, when present, says which prompts the deltas compare: only the samePrompts answered in both periods. newPrompts were answered only in this period and droppedPrompts only in the one before. The totals and current values (visibilityRate, totalMentions, totalCitations, share of voice, topic scores) still cover every prompt. promptComparison.visibilityBefore, visibilityNow and visibilityChange are the Visibility score on the shared prompts, so they are the real movement of the Visibility score. When newPrompts or droppedPrompts is above 0 and samePrompts is too, the prompt list changed: say so in one short clause (for example, "on the 640 prompts asked in both periods, the Visibility score held at 20.4; 1,851 prompts are new this period"), never pair visibilityBefore with visibilityRate.score, and never describe a lower or higher total as a fall, collapse, loss or gain unless its own delta says so. When samePrompts is 0, no change can be measured: say the period sets the baseline for the new prompts.

The headline metric is the Visibility score, visibilityRate.score: a score out of 100 that blends how often answers mention the brand (60%), how often they cite its site (25%) and how early it is named (15%). Call it "Visibility score" and write it as points out of 100, WITHOUT a % sign (for example "a Visibility score of 15.5/100"). promptPerformance[].score and topicPerformance[].score are the same score for one prompt or topic, and topicPerformance.change is a point change in it.

visibilityRate.ratePct is a different metric, "Prompts with a mention": the share of the prompts answered in the period whose answers named or cited the brand (visibilityRate.visiblePrompts of visibilityRate.promptCount). Call it "Prompts with a mention" and write it with a % sign or as "112 of 308 prompts". Never call it the visibility rate, the Visibility score or the headline. insights.avgVisibilityScore and promptPerformance[].avgVisibility are an older 0-100 intensity score: never a %, never the headline, and never called the Visibility score. A snapshot without visibilityRate.score has no Visibility score: lead with Prompts with a mention instead.

Platforms, engines, models and AI referrers appear by their display names (for example "ChatGPT", "Gemini", "ChatGPT API"). Write them exactly as given.

auditScore is one page's Site Audit score (auditScore.url) as of the period end, not a period metric. When auditScore.scale is 100, totalScore is 0-100 points, written WITHOUT a % sign, and previousScore is the same page's audit before it, not the previous period, so the change between them is in points. auditScore.range, when present, is the score's range over that page's last range.audits audits, written as "64 ± 2" (± range.plusMinus); range.low and range.high are the lowest and highest of those scores, not a change, so never describe them as a rise or fall.

aiRevenue, when present, is what visits from AI assistants bought in the period, as Google Analytics records purchases: revenue in the period, revenuePrev over the previous period of equal length, and sessions, the AI sessions behind it. Its currency is not known: write the amounts as plain numbers with no currency symbol or code (for example "12,480 in purchases from AI visits, up from 9,984").

For insights KPIs, mentionsChange and citationsChange are percentage changes, never raw counts. A null change with prevMentions or prevCitations equal to 0 means there is no meaningful percentage base: describe the current total as new growth from zero (for example, "354 new mentions"), not as a percentage. A null previous count means comparison data is unavailable. visibilityChange and sentimentChange are percentage-point changes.

Write a 1-2 paragraph executive summary in English for a marketing executive. It must tell the CHANGE STORY of the period, not describe a static snapshot:
- Open with the headline movement as an arc — e.g. "The Visibility score climbed from 42 to 48" — using promptComparison's visibilityBefore and visibilityNow when they have values, otherwise the visibility trend's first/last points (visibilityTrend[].score is the daily Visibility score) or the KPI deltas. When the snapshot includes visibilityRate.score, that Visibility score — not visibilityRate.ratePct and not insights.avgVisibilityScore — is the headline number: the report's KPI section leads with it, so the summary must agree with it. visibilityRate itself has no previous-period value in the snapshot, so state the Visibility score and Prompts with a mention as plain current facts and never invent a change or delta for them — do not subtract or compare them against insights.avgVisibilityScore or insights.visibilityChange, which describe a different metric's history. Draw the period's change story from metrics that do carry real deltas: mentions, citations, sentiment, share of voice, competitor movement.
- Name the DRIVER behind that movement when the data shows one: the platform, topic or prompt that moved most (share-of-voice shifts, best/weakest prompts, topic deltas).
- Name the biggest RISK when the data shows one: a competitor gaining ground, a topic or platform sliding, or citation share concentrating away from the brand.
- Close with the single most consequential implication or next focus, in one sentence.
- Be concrete: use the numbers from the snapshot. Never invent metrics that are not present.
- Cover only what the snapshot contains — reports include different sections, so skip anything absent. If no previous-period data exists, say the period sets the baseline instead of inventing a change.
- No headings, no bullet points, no markdown — plain prose only.`;

/**
 * Per-template flavor appended to the system prompt. The snapshot already
 * contains only that template's sections; this just steers the prose focus.
 */
const TEMPLATE_FLAVOR = {
  weekly_visibility:
    'This is a WEEKLY visibility summary: keep it to one tight paragraph focused on week-over-week movement in visibility, mentions and share of voice.',
  executive_summary: '',
  competitor_benchmark:
    'This is a COMPETITOR BENCHMARK report: lead with where the brand stands versus each competitor, who gained and who lost, and where the largest gaps are.',
  citation_sources:
    'This is a CITATION & SOURCES report: focus on citation reach, which domains and source types dominate, and notable concentration or gaps in the source mix.',
  board_report:
    'This is a one-page BOARD report: at most three short sentences for board members. Lead with the business outcome (AI visibility, AI traffic and, when present, AI revenue and how each moved), then the one driver behind it, then the next goal. No jargon, no lists.',
};

router.post('/summary', async (req, res) => {
  const userId = req.user?.id;
  // No `model` from the request: the summary isn't on the workspace's AI budget,
  // so the server's default model writes it, whatever a caller sends.
  const { brandId, snapshot, dateFrom, dateTo, template } = req.body || {};

  if (!brandId || !snapshot || typeof snapshot !== 'object') {
    return res.status(400).json({ success: false, message: 'brandId and snapshot are required' });
  }

  try {
    await assertBrandAccess(brandId, userId);

    const { data: brandRow } = await supabaseAdmin
      .from('brands')
      .select('name')
      .eq('id', brandId)
      .single();
    const brandName = brandRow?.name || 'the brand';

    const userPrompt = `Brand: ${brandName}
Report period: ${dateFrom || 'unknown'} to ${dateTo || 'unknown'}

Metric snapshot (JSON):
${JSON.stringify(namedSnapshot(snapshot), null, 2)}

Write the executive summary.`;

    const flavor = TEMPLATE_FLAVOR[template] || '';
    const { text: summary } = await generateText({
      model: resolveModel(),
      system: flavor ? `${SUMMARY_SYSTEM_PROMPT}\n\n${flavor}` : SUMMARY_SYSTEM_PROMPT,
      prompt: userPrompt,
    });
    // A prompt the provider blocks comes back as empty text, not as an error.
    if (!summary?.trim()) throw new Error('The AI model returned no summary.');

    return res.json({ success: true, summary: summary.trim() });
  } catch (err) {
    if (err.status) {
      return res.status(err.status).json({ success: false, message: err.message });
    }
    req.log.error({ err }, 'report summary generation failed');
    return res.status(500).json({ success: false, message: err.message });
  }
});

export default router;
