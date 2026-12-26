'use server';

import { z } from 'zod';
import { createClient } from '@/lib/supabase/server';
import {
  catalogSourceKey,
  type CatalogCounts,
  type CatalogFormat,
  type CatalogSource,
  type CatalogSyncStatus,
} from '@/lib/catalog';
import { readCatalogSources } from '@/lib/shopping/catalog-read';
import { assertWritable } from '@/lib/subscription-guard';
import { logFeed } from '@/lib/activity-log/connections';
import { sessionActorId } from '@/lib/activity-log/record';

/**
 * A brand's catalog sources (#1263, 00279, 00282), read and changed through
 * RLS: members read them; admins and managers add and remove feed URLs. The
 * API reads the feeds and stores, imports uploads, and connects and removes
 * stores (lib/catalog-client.ts).
 */

const FORMATS = ['auto', 'google_xml', 'csv', 'meta_csv'] as const;

/** The brand's sources, oldest first, each with its live products in the catalog. */
export async function listCatalogSources(brandId: string): Promise<CatalogSource[]> {
  if (!z.guid().safeParse(brandId).success) throw new Error('invalid');
  return readCatalogSources(await createClient(), brandId);
}

/** A source's read as the dashboard waits for it (00656): its row, and its live products. */
export interface CatalogReadRow {
  id: string;
  brandId: string;
  syncStartedAt: string | null;
  lastSyncedAt: string | null;
  lastStatus: CatalogSyncStatus | null;
  lastError: string | null;
  products: number;
  categories: number | null;
}

/**
 * The rows of the sources whose reads this browser waits for (lib/catalog-reads),
 * read through RLS: a source the person can't see, or one removed, is left out.
 * A read only: nothing is written, so it stays open on a read-only workspace.
 */
export async function readCatalogReads(sourceIds: string[]): Promise<CatalogReadRow[]> {
  const ids = (Array.isArray(sourceIds) ? sourceIds : [])
    .filter((id) => z.guid().safeParse(id).success)
    .slice(0, 10);
  if (!ids.length) return [];
  const supabase = await createClient();
  const { data, error } = await supabase
    .from('catalog_sources')
    .select('id, brand_id, sync_started_at, last_synced_at, last_status, last_error, last_counts')
    .in('id', ids);
  if (error) throw new Error(error.message);
  return Promise.all(
    (data ?? []).map(async (row) => {
      const { count } = await supabase
        .from('catalog_products')
        .select('id', { count: 'exact', head: true })
        .eq('brand_id', row.brand_id)
        .eq('source', catalogSourceKey(row.id))
        .is('removed_at', null);
      const counts = row.last_counts as unknown as CatalogCounts | null;
      return {
        id: row.id,
        brandId: row.brand_id,
        syncStartedAt: row.sync_started_at,
        lastSyncedAt: row.last_synced_at,
        lastStatus: row.last_status as CatalogSyncStatus | null,
        lastError: row.last_error,
        products: count ?? 0,
        categories: typeof counts?.categories === 'number' ? counts.categories : null,
      };
    }),
  );
}

export type AddFeedResult =
  | { ok: true; id: string }
  | { ok: false; code: 'invalid' | 'duplicate' | 'too_many' | 'forbidden' | 'failed' };

/** Adds a feed URL to a brand's sources: admins and managers. The API reads it daily. */
export async function addFeedSource(
  brandId: string,
  url: string,
  format: CatalogFormat = 'auto',
): Promise<AddFeedResult> {
  await assertWritable({ brandId });
  const address = typeof url === 'string' ? url.trim() : '';
  if (
    !z.guid().safeParse(brandId).success ||
    !FORMATS.includes(format) ||
    address.length > 2048 ||
    !/^https?:\/\/[^\s/]+/i.test(address) ||
    !URL.canParse(address)
  ) {
    return { ok: false, code: 'invalid' };
  }
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, code: 'forbidden' };
  const { data, error } = await supabase
    .from('catalog_sources')
    .insert({ brand_id: brandId, kind: 'feed_url', format, url: address, created_by: user.id })
    .select('id')
    .single();
  if (error?.code === '23505') return { ok: false, code: 'duplicate' };
  if (error?.code === '23514') return { ok: false, code: 'too_many' };
  if (error?.code === '42501') return { ok: false, code: 'forbidden' };
  if (error || !data) {
    console.error('Failed to add the feed:', error);
    return { ok: false, code: 'failed' };
  }
  await logFeed('connected', { brandId, actorId: user.id, url: address });
  return { ok: true, id: data.id };
}

/** Removes a feed or an upload, and with it its products: admins and managers. A store goes through the API. */
export async function removeCatalogSource(id: string): Promise<void> {
  await assertWritable();
  if (!z.guid().safeParse(id).success) throw new Error('invalid');
  const supabase = await createClient();
  const { data, error } = await supabase
    .from('catalog_sources')
    .delete()
    .eq('id', id)
    .select('id, brand_id, kind, url');
  if (error) throw new Error(error.message);
  if (!data?.length) throw new Error('forbidden');
  const [source] = data;
  if (source.kind === 'feed_url') {
    await logFeed('disconnected', {
      brandId: source.brand_id,
      actorId: await sessionActorId(supabase),
      url: source.url,
    });
  }
}
