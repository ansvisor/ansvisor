import { z } from 'zod';
import { createClient } from '@/lib/supabase/server';

/**
 * What the marks a person puts on a brand's citations share (videos marked
 * as ours, 00696; starred sites, 00772): read and saved as the signed-in
 * person, so the tables' policies apply, and changed by Admins and Managers.
 * Used by server actions only.
 */

type Client = Awaited<ReturnType<typeof createClient>>;

/** A database without the marks' table yet: no marks, nothing to change. */
export const MISSING_TABLE = new Set(['42P01', 'PGRST205']);

export const EDITORS = new Set(['admin', 'manager']);

// guid, not uuid: the demo brand's id is made by hand.
export const brandInput = z.guid();

/** The signed-in person, their role and their workspace. */
export async function signedIn() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) throw new Error('Unauthorized');
  const { data: profile, error } = await supabase
    .from('profiles')
    .select('role, organization_id')
    .eq('id', user.id)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!profile?.organization_id) throw new Error('No organization');
  return { supabase, user, role: profile.role, organizationId: profile.organization_id };
}

/** The brand, when it is in the person's workspace and not the demo; otherwise "not found". */
export async function editableBrand(
  supabase: Client,
  brandId: string,
  organizationId: string,
): Promise<string> {
  const { data, error } = await supabase
    .from('brands')
    .select('id')
    .eq('id', brandId)
    .eq('organization_id', organizationId)
    .eq('is_demo', false)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) throw new Error('Brand not found');
  return data.id;
}
