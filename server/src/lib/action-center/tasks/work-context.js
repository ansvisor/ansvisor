/**
 * What an action's tasks can name beyond its payload (AC maturity plan,
 * PR 2), read once as the action opens:
 *
 *  - its prompts' texts: a topic action keeps its topics' prompts by id
 *    (`promptIds`, work-scope.js), so its tasks named the topic alone. Read
 *    back as the brand's own, in the payload's order;
 *  - the brand's kind of site, when something says it (statedSiteTypeOf):
 *    a task's proof step and a new page's folder follow it, and none is the
 *    neutral wording;
 *  - the brand's pages (site_pages), only when the work writes a new page
 *    (writesNewPage): the new page's folder and the closest page are read
 *    from them (new-page.js).
 *
 * Reads only; no AI call. Throws on a failed read: the caller plans the
 * tasks without it rather than not at all.
 */

import supabaseAdmin from '../../../config/supabase.js';
import { statedSiteTypeOf } from '../../content-page-types.js';
import { writesNewPage } from './new-page.js';

/** Prompts read, as work-scope.js keeps them (MAX_SCOPE_PROMPTS). */
export const MAX_WORK_PROMPTS = 50;
/** Pages read: the inventory keeps up to 500 a brand (site_pages). */
export const MAX_WORK_PAGES = 500;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The prompt ids the payload keeps, once each, MAX_WORK_PROMPTS at most. */
export function workPromptIds(payload = {}) {
  const ids = Array.isArray(payload.promptIds) ? payload.promptIds : [];
  return [...new Set(ids.filter((id) => typeof id === 'string' && UUID.test(id)))].slice(
    0,
    MAX_WORK_PROMPTS,
  );
}

/**
 * @param {string} brandId
 * @param {Record<string, unknown>} payload
 * @param {{ db?: object }} [options]
 * @returns {Promise<{ prompts: {id: string, text: string}[], siteType: string|null,
 *   pages: {url: string, title: string|null, h1: string|null, description: string|null}[] }>}
 */
export async function readWorkContext(brandId, payload = {}, { db = supabaseAdmin } = {}) {
  const ids = workPromptIds(payload);
  const [promptsRes, brandRes, pagesRes] = await Promise.all([
    ids.length
      ? db
          .from('prompts')
          .select('id, text, prompt_sets!inner(brand_id)')
          .eq('prompt_sets.brand_id', brandId)
          .in('id', ids)
      : { data: [], error: null },
    db
      .from('brands')
      .select('site_type, industry, shopping_mode_enabled')
      .eq('id', brandId)
      .maybeSingle(),
    writesNewPage(payload)
      ? db
          .from('site_pages')
          .select('url, title, h1, description')
          .eq('brand_id', brandId)
          .order('ai_citations', { ascending: false })
          .limit(MAX_WORK_PAGES)
      : { data: [], error: null },
  ]);
  if (promptsRes.error) throw new Error(`prompts read: ${promptsRes.error.message}`);
  if (brandRes.error) throw new Error(`brand read: ${brandRes.error.message}`);
  if (pagesRes.error) throw new Error(`site_pages read: ${pagesRes.error.message}`);

  const texts = new Map(
    (promptsRes.data ?? [])
      .filter((row) => typeof row.text === 'string' && row.text.trim())
      .map((row) => [row.id, row.text.trim()]),
  );
  return {
    prompts: ids.filter((id) => texts.has(id)).map((id) => ({ id, text: texts.get(id) })),
    siteType: statedSiteTypeOf({
      siteType: brandRes.data?.site_type,
      industry: brandRes.data?.industry,
      shoppingModeEnabled: brandRes.data?.shopping_mode_enabled,
    }),
    pages: (pagesRes.data ?? []).filter((row) => typeof row.url === 'string'),
  };
}
