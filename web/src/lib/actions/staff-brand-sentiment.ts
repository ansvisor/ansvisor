'use server';

import { revalidatePath } from 'next/cache';
import { isChatStaff } from '@/lib/chat/staff';
import { isUuid } from '@/lib/staff-accounts';
import {
  BRAND_SEARCH_LIMIT,
  SENTIMENT_OFF_LIMIT,
  brandSearchPattern,
  type BrandSentimentResult,
  type StaffSentimentBrand,
} from '@/lib/staff-brand-sentiment';
import { supabaseAdmin } from '@/lib/supabase/admin';
import { createClient } from '@/lib/supabase/server';

/**
 * Sentiment by brand, from Ansvisor staff's Sentiment page
 * (/dashboard/admin/sentiment): the brands with sentiment off, a search by
 * name, and turning a brand's sentiment off or on (brands.sentiment_enabled,
 * 00622), logged with the workspace's other staff changes
 * (staff_account_changes). Only the server writes the column: a trigger
 * refuses it from an end user's JWT, so this writes with the admin client.
 * Staff only (STAFF_EMAILS, lib/chat/staff.ts): anyone else is told nothing
 * is there.
 */

const BRAND_COLUMNS = 'id, name, organization_id, sentiment_enabled, organizations(name)';

interface BrandRow {
  id: string;
  name: string;
  organization_id: string;
  sentiment_enabled: boolean | null;
  organizations: { name: string | null } | { name: string | null }[] | null;
}

/** The staff member's e-mail; anyone else is told nothing is there. */
async function staffEmail(): Promise<string> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user || !isChatStaff(user)) throw new Error('Not found');
  return (user.email ?? '').trim().toLowerCase();
}

function toBrand(row: BrandRow): StaffSentimentBrand {
  const org = Array.isArray(row.organizations) ? row.organizations[0] : row.organizations;
  return {
    id: row.id,
    name: row.name,
    organizationName: org?.name ?? null,
    sentimentEnabled: row.sentiment_enabled !== false,
  };
}

/** The brands whose sentiment staff turned off, by name. */
export async function listSentimentOffBrands(): Promise<StaffSentimentBrand[]> {
  await staffEmail();
  const { data, error } = await supabaseAdmin
    .from('brands')
    .select(BRAND_COLUMNS)
    .eq('sentiment_enabled', false)
    .order('name', { ascending: true })
    .limit(SENTIMENT_OFF_LIMIT);
  if (error) throw new Error(error.message);
  return ((data ?? []) as BrandRow[]).map(toBrand);
}

/** The brands whose name holds the query, in every workspace; no demo brand. */
export async function searchSentimentBrands(query: string): Promise<StaffSentimentBrand[]> {
  await staffEmail();
  const pattern = brandSearchPattern(query);
  if (!pattern) return [];
  const { data, error } = await supabaseAdmin
    .from('brands')
    .select(BRAND_COLUMNS)
    .ilike('name', pattern)
    .eq('is_demo', false)
    .order('name', { ascending: true })
    .limit(BRAND_SEARCH_LIMIT);
  if (error) throw new Error(error.message);
  return ((data ?? []) as BrandRow[]).map(toBrand);
}

/** Turns a brand's sentiment analysis off or on, and logs who did it. */
export async function setBrandSentiment(
  brandId: string,
  on: boolean,
): Promise<BrandSentimentResult> {
  const email = await staffEmail();
  if (!isUuid(brandId) || typeof on !== 'boolean') return { ok: false, reason: 'invalid' };

  const { data: brand, error } = await supabaseAdmin
    .from('brands')
    .select('id, name, organization_id, sentiment_enabled')
    .eq('id', brandId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!brand) return { ok: false, reason: 'not_found' };
  const before = brand.sentiment_enabled !== false;
  if (before === on) return { ok: true };

  const { error: updateError } = await supabaseAdmin
    .from('brands')
    .update({ sentiment_enabled: on })
    .eq('id', brand.id);
  if (updateError) throw new Error(updateError.message);

  const { error: logError } = await supabaseAdmin.from('staff_account_changes').insert({
    organization_id: brand.organization_id,
    staff_email: email,
    action: on ? 'brand_sentiment_turned_on' : 'brand_sentiment_turned_off',
    details: {
      before: { brand_id: brand.id, brand_name: brand.name, sentiment_enabled: before },
      after: { brand_id: brand.id, brand_name: brand.name, sentiment_enabled: on },
    },
  });
  // The change stays; a failed log line is said in the server's log.
  if (logError) {
    console.error('[staff-brand-sentiment] Could not log the change for brand', brand.id, logError);
  }

  revalidatePath('/dashboard/admin/sentiment');
  revalidatePath(`/dashboard/admin/accounts/${brand.organization_id}`);
  return { ok: true };
}
