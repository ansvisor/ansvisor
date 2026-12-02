import { cookies } from 'next/headers';
import { DASHBOARD_HOME, homeFor } from '@/config/home';
import { ACTIVE_BRAND_COOKIE, homeBrandId, type HomeBrandRow } from '@/lib/active-brand-cookie';
import { getMyMenu } from '@/lib/actions/menu-access';
import { readMyOpenIn } from '@/lib/chat/open-in-prefs';
import { startModeOf } from '@/lib/chat/open-in';
import { CHAT_AGENTIC_HREF, CHAT_HREF } from '@/lib/dashboard-navigation';
import { menuSectionOf } from '@/lib/menu-access';
import { createClient } from '@/lib/supabase/server';

/**
 * Whether the brand the person is on has any answer yet: their cookie's
 * brand (ACTIVE_BRAND_COOKIE) while their own client can read it, else the
 * one the dashboard opens with (homeBrandId). One row of prompt_results by
 * brand id, so it reads prompt_results' brand index: left to row-level
 * security alone it scanned the whole table where there is none (7.45 s on
 * production). Per brand, not per workspace: a brand just added to a
 * workspace with answers has none yet, and its Overview would be empty. A
 * read that fails reads as none: Tracked Prompts, never an empty Overview.
 */
async function hasBrandResults(): Promise<boolean> {
  try {
    const [supabase, cookieStore] = await Promise.all([createClient(), cookies()]);
    const { data: brands, error: brandsError } = await supabase
      .from('brands')
      .select('id, is_demo, demo_hidden_at')
      .order('created_at', { ascending: false });
    if (brandsError) return false;
    const brandId = homeBrandId(
      (brands ?? []) as HomeBrandRow[],
      cookieStore.get(ACTIVE_BRAND_COOKIE)?.value,
    );
    if (!brandId) return false;
    const { data, error } = await supabase
      .from('prompt_results')
      .select('id')
      .eq('brand_id', brandId)
      .limit(1);
    return !error && (data?.length ?? 0) > 0;
  } catch {
    return false;
  }
}

/**
 * The signed-in person's home (homeFor), by their menu as the sidebar reads
 * it (getMyMenu: their organization's menu for their role, their own
 * exceptions and work areas) and whether the brand they are on has answers
 * yet (hasBrandResults): Brand Visibility's Overview once it has, else
 * Tracked Prompts, else Action Center › Today when neither is on their
 * menu. A first run under way (`firstRun`, a ?jobId= from setup or a new
 * brand) always opens Tracked Prompts, where its progress is. Without a
 * person or an organization to read, the default home: the dashboard's
 * layout sends them on from there.
 *
 * `start`: a sign-in with no page asked for (START_PATH). With the new Chat
 * on, it opens the mode the person chose in Settings › Appearance (Open
 * Ansvisor in, 00572): Chat Home for Chat, or Last used when that was Chat,
 * while Chat is on their menu; else their home, as before. Server only.
 */
export async function readMyHome({
  firstRun = false,
  start = false,
}: { firstRun?: boolean; start?: boolean } = {}): Promise<string> {
  try {
    const [menu, hasResults, openIn] = await Promise.all([
      getMyMenu(),
      firstRun ? Promise.resolve(false) : hasBrandResults(),
      start && !firstRun ? readMyOpenIn() : Promise.resolve(null),
    ]);
    if (
      openIn &&
      startModeOf({
        ...openIn,
        chatOnMenu: !menu.hidden.includes(menuSectionOf(CHAT_HREF) ?? ''),
      }) === 'chat'
    ) {
      return CHAT_AGENTIC_HREF;
    }
    return homeFor(menu.hidden, { hasResults });
  } catch {
    return DASHBOARD_HOME;
  }
}
