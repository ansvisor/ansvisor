import type { SupabaseClient } from '@supabase/supabase-js';

/** An ISO 4217 code as the sync keeps it, or null for anything else. */
export function currencyCode(value: unknown): string | null {
  return typeof value === 'string' && /^[A-Z]{3}$/.test(value) ? value : null;
}

/**
 * The currency Google Analytics reports the brand's revenue in
 * (brands.ga_currency, 00755), or null while it isn't known: no sync since
 * the property was picked, or Analytics didn't say. A failed read is null
 * too: amounts still show, with their currency said to be unknown.
 */
export async function readGaCurrency(
  supabase: Pick<SupabaseClient, 'from'>,
  brandId: string,
): Promise<string | null> {
  try {
    const { data, error } = await supabase
      .from('brands')
      .select('ga_currency')
      .eq('id', brandId)
      .maybeSingle();
    if (error) throw new Error(error.message);
    return currencyCode((data as { ga_currency?: unknown } | null)?.ga_currency);
  } catch (err) {
    console.error('[ga-currency] read failed', err instanceof Error ? err.message : err);
    return null;
  }
}
