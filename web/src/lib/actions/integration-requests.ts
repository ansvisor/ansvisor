'use server';

import { assertWritable } from '@/lib/subscription-guard';
import { createClient } from '@/lib/supabase/server';
import {
  OTHER_INTEGRATION_KEY,
  OTHER_REQUESTS_PER_DAY,
  isSoonKey,
} from '@/config/integrations-soon';
import {
  cleanRequestNote,
  requestBrandSchema,
  soonKeySchema,
  type RequestNoteProblem,
} from '@/lib/integration-requests';

/**
 * Settings › Integrations' Coming soon requests (integration_requests, 00571):
 * I want this on a card, clicked again to take it back, and a "Don't see
 * yours?" note. Everything is read and written as the signed-in person,
 * through their own client: row-level security keeps each row theirs, in
 * their organization, on a brand they can access. No admin client. The
 * organization and the person are the session's, never the browser's, and
 * every query names both.
 */

export type IntegrationRequestsRead =
  | {
      ok: true;
      /** The Coming soon keys the person asked for. */
      keys: string[];
      /** Their "Don't see yours?" requests in the last 24 hours. */
      sentToday: number;
    }
  | { ok: false };

export type IntegrationRequestResult =
  | { ok: true; requested: boolean }
  | { ok: false; error: 'invalid' | 'server' };

export type SendIntegrationRequestResult =
  | { ok: true }
  | { ok: false; error: RequestNoteProblem | 'invalid' | 'tooMany' | 'server' };

/** A day, for the "Don't see yours?" limit. */
const DAY_MS = 24 * 60 * 60 * 1000;
/** Postgres: a unique index already holds the row (asked before, in another tab). */
const UNIQUE_VIOLATION = '23505';
/** Postgres: 00571's daily limit refused the row. */
const LIMIT_REACHED = '54000';

/** The signed-in person and their organization, through their own session; null when either is missing. */
async function whoAsks() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) throw new Error('Unauthorized');
  const { data: profile, error } = await supabase
    .from('profiles')
    .select('organization_id')
    .eq('id', user.id)
    .maybeSingle();
  if (error || !profile?.organization_id) return null;
  return { supabase, userId: user.id, organizationId: profile.organization_id as string };
}

/** The person's own requests: the keys they asked for, and their notes sent today. */
export async function readIntegrationRequests(): Promise<IntegrationRequestsRead> {
  const asker = await whoAsks();
  if (!asker) return { ok: false };
  const { supabase, userId, organizationId } = asker;
  const { data, error } = await supabase
    .from('integration_requests')
    .select('integration_key, created_at')
    .eq('user_id', userId)
    .eq('organization_id', organizationId)
    .order('created_at', { ascending: false })
    .limit(200);
  if (error || !data) return { ok: false };
  const since = Date.now() - DAY_MS;
  const keys = new Set<string>();
  let sentToday = 0;
  for (const row of data as { integration_key: string; created_at: string }[]) {
    if (row.integration_key === OTHER_INTEGRATION_KEY) {
      if (new Date(row.created_at).getTime() > since) sentToday += 1;
    } else if (isSoonKey(row.integration_key)) {
      keys.add(row.integration_key);
    }
  }
  return { ok: true, keys: [...keys], sentToday };
}

/**
 * I want this (`wanted`), or clicked again to take it back, for a Coming
 * soon key, on the brand on screen (or none). Asking twice keeps one row.
 */
export async function setIntegrationRequest(
  key: string,
  wanted: boolean,
  brandId: string | null,
): Promise<IntegrationRequestResult> {
  const parsedKey = soonKeySchema.safeParse(key);
  const parsedBrand = requestBrandSchema.safeParse(brandId ?? null);
  if (!parsedKey.success || !parsedBrand.success || typeof wanted !== 'boolean') {
    return { ok: false, error: 'invalid' };
  }
  await assertWritable({ brandId });
  const asker = await whoAsks();
  if (!asker) return { ok: false, error: 'server' };
  const { supabase, userId, organizationId } = asker;

  if (!wanted) {
    const { error } = await supabase
      .from('integration_requests')
      .delete()
      .eq('user_id', userId)
      .eq('organization_id', organizationId)
      .eq('integration_key', parsedKey.data);
    if (error) return { ok: false, error: 'server' };
    return { ok: true, requested: false };
  }

  const { error } = await supabase.from('integration_requests').insert({
    organization_id: organizationId,
    brand_id: parsedBrand.data,
    user_id: userId,
    integration_key: parsedKey.data,
  });
  // Asked already (another tab): it stays asked.
  if (error && error.code !== UNIQUE_VIOLATION) return { ok: false, error: 'server' };
  return { ok: true, requested: true };
}

/**
 * "Don't see yours?": the person's words, checked here whatever the form
 * checked, at most OTHER_REQUESTS_PER_DAY a day (00571 holds the limit too).
 */
export async function sendIntegrationRequest(
  note: string,
  brandId: string | null,
): Promise<SendIntegrationRequestResult> {
  const cleaned = cleanRequestNote(note);
  if (!cleaned.ok) return { ok: false, error: cleaned.problem };
  const parsedBrand = requestBrandSchema.safeParse(brandId ?? null);
  if (!parsedBrand.success) return { ok: false, error: 'invalid' };
  await assertWritable({ brandId });
  const asker = await whoAsks();
  if (!asker) return { ok: false, error: 'server' };
  const { supabase, userId, organizationId } = asker;

  const { count, error: countError } = await supabase
    .from('integration_requests')
    .select('id', { count: 'exact', head: true })
    .eq('user_id', userId)
    .eq('organization_id', organizationId)
    .eq('integration_key', OTHER_INTEGRATION_KEY)
    .gte('created_at', new Date(Date.now() - DAY_MS).toISOString());
  if (countError) return { ok: false, error: 'server' };
  if ((count ?? 0) >= OTHER_REQUESTS_PER_DAY) return { ok: false, error: 'tooMany' };

  const { error } = await supabase.from('integration_requests').insert({
    organization_id: organizationId,
    brand_id: parsedBrand.data,
    user_id: userId,
    integration_key: OTHER_INTEGRATION_KEY,
    note: cleaned.note,
  });
  if (error?.code === LIMIT_REACHED) return { ok: false, error: 'tooMany' };
  if (error) return { ok: false, error: 'server' };
  return { ok: true };
}
