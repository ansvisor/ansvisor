import { cookies } from 'next/headers';
import { ACTION_CENTER_PLAYBOOK, ACTION_CENTER_TODAY } from '@/lib/action-center/tabs';
import { ACTIVE_BRAND_COOKIE, homeBrandId, type HomeBrandRow } from '@/lib/active-brand-cookie';
import { getPlaybook } from '@/lib/actions/playbooks';
import { winsComplete } from '@/lib/playbooks/state';
import { createClient } from '@/lib/supabase/server';

/**
 * The tab the Action Center opens on (owner 2026-12-04): the brand's
 * playbook until its first wins are complete, Today after. The brand is the
 * one on the person's screen (ACTIVE_BRAND_COOKIE), as their home reads it.
 * A read that fails, or no brand, opens Today. Server only.
 */
export async function actionCenterLanding(): Promise<string> {
  try {
    const [supabase, cookieStore] = await Promise.all([createClient(), cookies()]);
    const { data: brands, error } = await supabase
      .from('brands')
      .select('id, is_demo, demo_hidden_at')
      .order('created_at', { ascending: false });
    if (error) return ACTION_CENTER_TODAY;
    const brandId = homeBrandId(
      (brands ?? []) as HomeBrandRow[],
      cookieStore.get(ACTIVE_BRAND_COOKIE)?.value,
    );
    if (!brandId) return ACTION_CENTER_TODAY;
    const playbook = await getPlaybook(brandId);
    return playbook && !winsComplete(playbook) ? ACTION_CENTER_PLAYBOOK : ACTION_CENTER_TODAY;
  } catch (err) {
    console.error('[playbooks] could not choose the Action Center tab:', err);
    return ACTION_CENTER_TODAY;
  }
}
