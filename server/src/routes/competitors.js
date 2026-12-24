import { Router } from 'express';
import { generateObject } from 'ai';
import { z } from 'zod';
import { resolveModel } from '../lib/ai-provider.js';
import { MANAGER_ROLES, allowRole } from '../lib/access.js';
import { brandSetupSchema } from '../lib/brand-setup-input.js';
import { uniqueCompetitors } from '../lib/competitor-suggestions.js';
import { getLanguageName } from '../lib/languages.js';
import { withRetry } from '../lib/retry.js';
import { webResearch } from '../lib/web-research.js';

const router = Router();

const competitorSchema = z.object({
  competitors: z
    .array(
      z.object({
        name: z.string().describe('Company/brand display name'),
        domain: z.string().describe('Root domain without protocol, e.g. "asana.com"'),
      }),
    )
    .min(3)
    .max(10),
  // Optional: a verdict the model leaves out mustn't fail the competitors.
  isEcommerce: z
    .boolean()
    .optional()
    .describe(
      'True only when the brand itself sells products shoppers buy online: an online store, a direct-to-consumer brand or a retailer, with product pages and a checkout. False for software, services, agencies, media, restaurants and B2B-only sellers.',
    ),
});

/** English country name for a region code ("TR" → "Turkey"), or null. */
function countryName(region) {
  const code = String(region || '')
    .split('-')[0]
    .toUpperCase();
  if (!/^[A-Z]{2}$/.test(code)) return null;
  try {
    return new Intl.DisplayNames(['en'], { type: 'region' }).of(code) || null;
  } catch {
    return null;
  }
}

/**
 * POST /api/competitors/suggest
 * Body: { brandName, industry, description?, website?, region?, language? }
 * Returns: { competitors: [{ name, domain }], isEcommerce }
 *
 * Researches the brand with the model's web search, then structures the
 * results with generateObject. The website pins down which company the name
 * means, and the region which market its local rivals come from. Both the
 * global leaders of its main category and those local rivals are asked for
 * (Lacoste setup, 1 Dec 2026: good local picks, but not Ralph Lauren), each
 * company once (uniqueCompetitors). The same look at the site says whether
 * the brand sells products online (isEcommerce), which setup uses to turn
 * on Shopping mode.
 */
router.post('/suggest', async (req, res) => {
  try {
    const parsed = brandSetupSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      return res.status(400).json({ error: 'Invalid request', details: parsed.error.message });
    }
    // A web search and a model: admins and managers, who set brands up (2026-11-03).
    const refusal = 'Only admins and managers can suggest competitors.';
    if (!(await allowRole(res, req.user.id, MANAGER_ROLES, refusal, 'ai'))) return;
    const { brandName, industry, description, website, region, language } = parsed.data;
    const langName = getLanguageName(language);
    const country = countryName(region);

    const competitorModel =
      process.env.COMPETITOR_SUGGESTION_MODEL || 'google/gemini-3-flash-preview';

    // Phase 1: web search to find real competitors
    const market = country ? `in ${country}` : `in the ${langName}-speaking market`;
    const researchPrompt = `Search the web and find 5-10 competitors of "${brandName}"${website ? ` (${website})` : ''}.
Industry: ${industry || 'Not specified'}
Description: ${description || 'Not specified'}
Market: ${country || 'Not specified'}, language ${langName}

${website ? `First look up ${website} to understand exactly what "${brandName}" sells and to whom — the name alone may refer to other companies.\n\n` : ''}Then find REAL companies that compete directly with it — selling similar products/services to similar audiences — in two groups, and include both:
1. Global category leaders: 2-4 of the best-known brands worldwide in "${brandName}"'s main category, the ones people compare it with anywhere, as long as they also sell ${market}.
2. Local rivals: 3-6 companies a customer ${market} would actually compare it with, local brands and stores included.
List each company once, even when it fits both groups. For each competitor, provide the company name and their actual website domain.

Finally, say whether "${brandName}" itself sells products that shoppers buy online, through an online store with product pages and a checkout.`;

    // #379 — retry the WHOLE two-phase flow: the schema's .min(3) means a
    // Phase-2 under-count throws NoObjectGeneratedError, and re-running the
    // research gives the structuring phase fresh material to work with.
    const { object } = await withRetry(
      async () => {
        const research = await webResearch(competitorModel, researchPrompt);
        req.log.info(
          { model: competitorModel, searched: research.searched, sources: research.sources },
          'competitor research',
        );

        // Phase 2: structure the research into the schema
        return generateObject({
          model: resolveModel(competitorModel),
          schema: competitorSchema,
          system: `Extract competitor information from the research below. Only include companies with REAL, verified domains. Return the root domain (e.g. "monday.com"), not full URLs. Keep both the global category leaders and the local rivals the research found, each company once: never two with the same name or domain. Do NOT include "${brandName}"${website ? ` (${website})` : ''} itself. Set isEcommerce from what the research says "${brandName}" sells, and false when it doesn't say.`,
          prompt: research.text,
        });
      },
      { attempts: 3, baseDelayMs: 500, label: 'competitor-suggest' },
    );

    return res.json({
      competitors: uniqueCompetitors(object.competitors, { brandName, website }),
      isEcommerce: object.isEcommerce === true,
    });
  } catch (error) {
    req.log.error({ err: error }, 'competitor suggestion error');
    return res.status(500).json({
      error: 'Failed to generate competitor suggestions',
      details: error.message,
    });
  }
});

export default router;
