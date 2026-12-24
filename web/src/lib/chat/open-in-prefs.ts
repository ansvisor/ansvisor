import { createClient } from '@/lib/supabase/server';
import { chatAgenticEnabled } from '@/lib/chat/flag';
import { appModeOf, openInOf, type AppMode, type OpenIn } from '@/lib/chat/open-in';

type Reader = Awaited<ReturnType<typeof createClient>>;

/** Where a sign-in opens for the person (00572), and the mode they were in last. */
export interface OpenInPrefs {
  openIn: OpenIn;
  lastMode: AppMode | null;
}

/**
 * The person's Open Ansvisor in and last mode, read as the person (their own
 * row, 00400's policies); null when it can't be read (a database without
 * 00572's columns yet), which reads as today's Workspace. No row yet: the
 * defaults. Server only.
 */
export async function readOpenInPrefs(
  supabase: Reader,
  userId: string,
): Promise<OpenInPrefs | null> {
  try {
    const { data, error } = await supabase
      .from('chat_user_prefs')
      .select('open_in, last_mode')
      .eq('user_id', userId)
      .maybeSingle();
    if (error) return null;
    return { openIn: openInOf(data?.open_in), lastMode: appModeOf(data?.last_mode) };
  } catch {
    return null;
  }
}

/**
 * The signed-in person's choice, for a sign-in's landing: null when nobody
 * is signed in, the new Chat is off for their workspace (no choice to
 * make: the Workspace, as before) or it can't be read.
 */
export async function readMyOpenIn(): Promise<OpenInPrefs | null> {
  try {
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) return null;
    const { data: profile } = await supabase
      .from('profiles')
      .select('organization_id')
      .eq('id', user.id)
      .maybeSingle();
    if (!chatAgenticEnabled(profile?.organization_id ?? null)) return null;
    return await readOpenInPrefs(supabase, user.id);
  } catch {
    return null;
  }
}
