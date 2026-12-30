import { z } from 'zod';
import { WHY_METRICS } from '@/lib/chat/why/explain';
import { contentUuid } from '@/lib/mcp/content-schemas';
import { teamNotesFor } from '@/lib/mcp/brand-notes';
import { CHANGE_ONLY_METRICS, explainFor } from '@/lib/mcp/why-alert';
import { FIXTURE_IDS, defineTool } from './define-tool';

/**
 * Chat's Why did it move read (CHAT-22 §1, CHAT-20 §9 row 72): why a
 * tracked number changed between two periods, from scheduled tracking only
 * (Addendum 2 G) and with no model call (lib/chat/why/explain.ts). The
 * engine keeps each analysis it ran in chat_why_analyses (00420), so the
 * numbers the answer says can be shown again. Every role, on every plan
 * (§1 item 11), the data limited to the plan's engines.
 */

const BRAND = FIXTURE_IDS.brand;

const day = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'A day as YYYY-MM-DD')
  .optional();

export const WHY_TOOLS = [
  defineTool({
    name: 'explain_change',
    class: 'read',
    area: 'visibility',
    description:
      "Why a brand's tracked number moved between two periods: the Visibility score on the Insights card (visibility_score), visibility, mention rate, share of voice, citation rate or average position. visibility = visible prompts / tracked prompts; a Visibility written out of 100 (\"12.1/100\") is the Insights Visibility score, so ask for visibility_score; the Insights Visibility score is visibility_score, split into its mention rate, citation rate and position parts. Gives the values and change, whether it is beyond normal swing, the day it changed, what a changed prompt set explains, and the ranked causes (a lost or won citation, a competitor entering, a site change) with their share and confidence. Always gives the facts too, also within normal swing, on few answers or for a new brand: `moved` (each platform and topic before and now, the prompts lost and gained, the competitor that gained there) and `named` (who answers name most, before and now, and who rose most). By default the app compares the period read (the page's, else the person's range) with as many days just before it, as the pages compare a change, up to yesterday; Last 24 hours compares the last 7 days with the 7 before. A period under 3 days, or one with nothing tracked before it, is compared on the nearest days that can be, and `asked` says so. Give both periods only for periods the person named, or `around` for a day they named. One of the brand's sharp changes (the page's \"Sharp changes\"): the app sets which when the message carries one; typed by hand, give its metric, platform and both exact periods; a competitor's number: `competitor`. Then `change` leads: its subject, the values as on the page, whether the prompt list changed or the same prompts moved, the prompts where it moved most, where a competitor took the brand's place, and pages cited now that weren't before. `team_notes`, when there, are what the brand's team wrote down on days of the two periods: context to mention with its day, never a proven cause. Computed from scheduled tracking, never by asking an engine.",
    minRole: 'analyst',
    planGate: { platforms: true },
    brandOf: { input: 'brand_id' },
    costClass: 'C1',
    labelKey: 'whyChange',
    route: '/dashboard/insights',
    mcpTool: null,
    specRow: '72',
    inputSchema: z.object({
      brand_id: contentUuid.describe('Brand id, from list_brands.'),
      metric: z
        .enum([...WHY_METRICS, ...CHANGE_ONLY_METRICS])
        .describe(
          'visibility_score (the AI Visibility score on the Insights card: 0.6 × mention rate + 0.25 × citation rate + 0.15 × position factor), visibility (the share of tracked prompts where the brand appears: visible prompts / tracked prompts), mention_rate, share_of_voice, citations (answers citing its pages), avg_position, negative_sentiment (negative answers among those naming the brand) or citation_share (the share of cited pages that are its own). A sharp change\'s "Visibility" is visibility_score.',
        ),
      model: z.string().optional().describe('A model slug, or comma-separated slugs.'),
      alert_id: contentUuid
        .optional()
        .describe(
          'Set by the app when the message carries a sharp change: the read is about exactly that one.',
        ),
      alert_without: z
        .array(z.enum(['platform', 'days']))
        .max(2)
        .optional()
        .describe('Set by the app: what of that change the person took off their question.'),
      competitor: z
        .string()
        .trim()
        .min(1)
        .max(200)
        .optional()
        .describe('A tracked competitor, by name or id, when the number is theirs.'),
      region: z.string().optional().describe('A region code, e.g. "US" or "TR".'),
      topic_id: contentUuid.optional().describe('Topic id, from list_topics.'),
      period_a_from: day.describe('The earlier period’s first day.'),
      period_a_to: day.describe('The earlier period’s last day.'),
      period_b_from: day.describe('The later period’s first day.'),
      period_b_to: day.describe('The later period’s last day.'),
      around: day.describe(
        'A day the person named: the 7 days before it against it and the 6 after.',
      ),
    }),
    run: async (ctx, input) => {
      const result = await explainFor(ctx, {
        brandId: input.brand_id,
        metric: input.metric,
        alertId: input.alert_id,
        alertWithout: input.alert_without,
        competitor: input.competitor,
        model: input.model,
        region: input.region,
        topicId: input.topic_id,
        // Any day given: all four are needed (whyPeriods says so).
        periods:
          input.period_a_from || input.period_a_to || input.period_b_from || input.period_b_to
            ? {
                a: { from: input.period_a_from, to: input.period_a_to },
                b: { from: input.period_b_from, to: input.period_b_to },
              }
            : undefined,
        around: input.around,
      });
      if (!result || !('analysis' in result)) return result;
      const { period_a, period_b } = result.analysis;
      const notes = await teamNotesFor(ctx, input.brand_id, {
        from: period_a.from < period_b.from ? period_a.from : period_b.from,
        to: period_a.to > period_b.to ? period_a.to : period_b.to,
      });
      return notes ? { ...result, team_notes: notes } : result;
    },
    fixture: { input: { brand_id: BRAND, metric: 'visibility' } },
  }),
];
