'use server';

import { z } from 'zod';
import { createClient } from '@/lib/supabase/server';
import { assertWritable } from '@/lib/subscription-guard';
import { brandRulesValid } from '@/lib/content/brand-rules';

/**
 * A brand's rules for its prompt suggestions (00764), followed by everything
 * that writes suggestions for it. Anyone who can read the brand reads them;
 * null before 00764 or when they can't be read, so nothing is offered to
 * edit. Never throws.
 */
export async function getPromptRules(brandId: string): Promise<string[] | null> {
  if (!z.guid().safeParse(brandId).success) return null;
  try {
    const supabase = await createClient();
    const { data, error } = await supabase
      .from('brands')
      .select('prompt_rules')
      .eq('id', brandId)
      .maybeSingle();
    if (error) {
      if (!missingColumn(error)) {
        console.error('[prompt-rules] could not read the rules:', error.message);
      }
      return null;
    }
    return data?.prompt_rules ?? null;
  } catch (err) {
    console.error('[prompt-rules] could not read the rules:', err);
    return null;
  }
}

/**
 * Save them, as parseBrandRules leaves them (trimmed, each once), at most 30
 * of 300 characters. Admins and managers (brands: admin/manager update);
 * never throws: what was saved, or why not.
 */
export async function setPromptRules(
  brandId: string,
  rules: string[],
): Promise<{ ok: true; rules: string[] } | { ok: false; reason: 'invalid' | 'failed' }> {
  if (!z.guid().safeParse(brandId).success || !Array.isArray(rules) || !brandRulesValid(rules)) {
    return { ok: false, reason: 'invalid' };
  }
  try {
    await assertWritable({ brandId });
    const supabase = await createClient();
    const { data, error } = await supabase
      .from('brands')
      .update({ prompt_rules: rules })
      .eq('id', brandId)
      .select('prompt_rules');
    if (error || !data?.length) {
      if (error) console.error('[prompt-rules] could not save the rules:', error.message);
      return { ok: false, reason: 'failed' };
    }
    return { ok: true, rules: data[0].prompt_rules };
  } catch (err) {
    console.error('[prompt-rules] could not save the rules:', err);
    return { ok: false, reason: 'failed' };
  }
}

/** Whether the database has no brands.prompt_rules yet (the web deployed ahead of 00764). */
function missingColumn(error: { code?: string; message: string }): boolean {
  return (
    (error.code === '42703' || error.code === 'PGRST204') && error.message.includes('prompt_rules')
  );
}
