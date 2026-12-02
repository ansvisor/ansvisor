import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/types/supabase';
import { contentRulesOf } from './content-rules';
import { readDraftBriefWith, readDraftSourcesWith } from './draft-reads';
import { readDraftRules } from './draft-rules-read';
import type { HowMade } from './how-made';
import { buildSourceGroups } from './sources';

/**
 * What a draft's "How this content was made" page tells (lib/content/how-made.ts),
 * read for the person: the draft through their own session, so the row policy
 * decides what they may read (null when the draft isn't theirs), the opportunity
 * only of the draft's own brand. The content rules are read with the service
 * role, since they check the page as the editor does, but only for the
 * organization the draft's brand belongs to, read through the person's session.
 * A part that can't be read is left out, never guessed.
 */

const oneOf = <T extends string>(value: unknown, list: readonly T[]): T | null =>
  list.includes(value as T) ? (value as T) : null;

const texts = (list: string[] | undefined | null) =>
  (list ?? []).map((item) => item.trim()).filter(Boolean);

export async function readHowMade(
  supabase: SupabaseClient<Database>,
  id: string,
): Promise<HowMade | null> {
  const { data: draft, error } = await supabase
    .from('content_drafts')
    .select(
      'id, brand_id, title, method, source_url, opportunity_id, score_before, score_after, created_at, updated_at, brands(organization_id, content_rules)',
    )
    .eq('id', id)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!draft) return null;
  const brand = Array.isArray(draft.brands) ? draft.brands[0] : draft.brands;

  const readOpportunity = async () => {
    if (!draft.opportunity_id) return null;
    const { data } = await supabase
      .from('content_opportunities')
      .select('title, type, impact, opportunity_score, created_at')
      .eq('id', draft.opportunity_id)
      .eq('brand_id', draft.brand_id)
      .maybeSingle();
    return data;
  };
  const [opportunity, briefRead, sourcesRead, rulesRead] = await Promise.all([
    readOpportunity().catch(() => null),
    readDraftBriefWith(supabase, id).catch(() => null),
    readDraftSourcesWith(supabase, id).catch(() => null),
    brand?.organization_id
      ? readDraftRules({ organizationId: brand.organization_id, draftId: id }).catch(() => null)
      : Promise.resolve(null),
  ]);

  const groups = sourcesRead
    ? buildSourceGroups(sourcesRead.data, sourcesRead.choices, {
        title: draft.title,
        sourceUrl: draft.source_url,
      })
    : [];
  const named = (kind: string) =>
    groups
      .find((g) => g.kind === kind)
      ?.rows.filter((row) => row.included)
      .map((row) => row.name) ?? [];

  const brief = briefRead?.brief;
  const standards = contentRulesOf(brand?.content_rules);
  const hasStandards =
    standards.voice.trim() !== '' ||
    standards.always.length > 0 ||
    standards.never.length > 0 ||
    standards.signatureTerms.length > 0;
  const counted = rulesRead?.checked.filter((c) => c.rule.on && c.status.state !== 'info') ?? [];

  return {
    method: draft.method === 'optimize' ? 'optimize' : 'create',
    opportunity: opportunity
      ? {
          title: opportunity.title,
          type: oneOf(opportunity.type, ['owned', 'earned'] as const),
          impact: oneOf(opportunity.impact, ['high', 'medium', 'low'] as const),
          score: opportunity.opportunity_score,
          foundAt: opportunity.created_at,
        }
      : null,
    prompts: texts(named('prompt')),
    fanouts: texts(named('fanout')),
    brief:
      brief && (brief.goal || brief.audience || brief.outline.length || brief.keywords.length)
        ? {
            goal: brief.goal,
            audience: brief.audience,
            outline: texts(brief.outline.map((s) => s.heading)),
            keywords: texts(brief.keywords),
          }
        : null,
    standards: hasStandards
      ? {
          voice: standards.voice.trim(),
          always: texts(standards.always),
          never: texts(standards.never),
          signatureTerms: texts(standards.signatureTerms),
        }
      : null,
    rules: rulesRead
      ? {
          met: rulesRead.met,
          total: rulesRead.total,
          passed: counted.filter((c) => c.status.state === 'ok').map((c) => c.rule.key),
          open: counted.filter((c) => c.status.state === 'bad').map((c) => c.rule.key),
        }
      : null,
    products: texts(brief?.entities?.products),
    sources: texts(named('cited_page')),
    quality:
      draft.score_before !== null || draft.score_after !== null
        ? { before: draft.score_before, after: draft.score_after }
        : null,
    createdAt: draft.created_at,
    updatedAt: draft.updated_at,
  };
}
