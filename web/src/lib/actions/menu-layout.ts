'use server';

import { createClient } from '@/lib/supabase/server';
import { normalizeMenuLayout, type MenuLayout } from '@/lib/menu-layout';

/**
 * How the person arranged their own left menu (profiles.menu_layout, 00779),
 * kept as the person on their own row. UI state that costs nothing, so it
 * stays open while the workspace is read-only. Answers as a value and never
 * throws.
 */
export async function saveMenuLayout(layout: MenuLayout): Promise<{ ok: boolean }> {
  const clean = normalizeMenuLayout(layout);
  if (!clean) return { ok: false };
  try {
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) return { ok: false };
    const { error } = await supabase
      .from('profiles')
      .update({ menu_layout: { order: clean.order, hidden: clean.hidden } })
      .eq('id', user.id);
    if (error) {
      console.error('[menu-layout] could not keep the menu:', error.message);
      return { ok: false };
    }
    return { ok: true };
  } catch (error) {
    console.error('[menu-layout] could not keep the menu:', error);
    return { ok: false };
  }
}
