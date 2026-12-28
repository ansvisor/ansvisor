import { BROWSER_API_BASE_URL } from '@/config/api';
import { INTEGRATION_READ_TIMEOUT_MS } from '@/lib/integrations-client';
import { createClient } from '@/lib/supabase/client';

/** A site page as the suggestion picker shows it (owner, 2026-12-22). */
export interface PickerPage {
  /** Its Analytics landing path. */
  path: string;
  /** Visits in the last 28 days, all sources. */
  sessions: number;
  /** Of those, the ones AI assistants sent. */
  aiSessions: number;
  /** Without Analytics: what the page calls itself, and how often AI answers cite it. */
  title?: string | null;
  citations?: number;
}

/** Where the pages come from: Analytics, or the site's own page list without it. */
export type PickerPagesFrom = 'analytics' | 'site';

/**
 * A page of the brand's site pages to pick a suggestion list from, most
 * visited first, or without Analytics most cited first. Null when it can't be read.
 */
export async function listPickerPages(
  brandId: string,
  { search, offset }: { search: string; offset: number },
): Promise<{ pages: PickerPage[]; total: number; from: PickerPagesFrom } | null> {
  try {
    const {
      data: { session },
    } = await createClient().auth.getSession();
    if (!session) return null;
    const query = new URLSearchParams({ offset: String(offset) });
    if (search.trim()) query.set('search', search.trim());
    const res = await fetch(
      `${BROWSER_API_BASE_URL}/api/prompts/suggestions/${encodeURIComponent(brandId)}/pages?${query}`,
      {
        headers: { Authorization: `Bearer ${session.access_token}` },
        signal: AbortSignal.timeout(INTEGRATION_READ_TIMEOUT_MS),
      },
    );
    if (!res.ok) return null;
    const body = (await res.json()) as {
      pages?: PickerPage[];
      total?: number;
      from?: PickerPagesFrom;
    };
    return {
      pages: body.pages ?? [],
      total: Number(body.total ?? 0),
      from: body.from ?? 'analytics',
    };
  } catch (err) {
    console.error('Failed to read the pages to pick from:', err);
    return null;
  }
}
