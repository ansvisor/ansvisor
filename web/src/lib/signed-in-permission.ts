import type { SupabaseClient } from '@supabase/supabase-js';
import type { Permission } from '@/lib/permissions';
import type { Database } from '@/types/supabase';

/**
 * Whether the signed-in person may do what `permission` names, by the
 * database's has_permission() (00670) asked with their own client: about
 * themselves only, as it allows. Throws when it can't be read.
 */
export async function signedInHasPermission(
  supabase: SupabaseClient<Database>,
  permission: Permission,
): Promise<boolean> {
  const { data, error } = await supabase.rpc('has_permission', { p_permission: permission });
  if (error) throw new Error(`Could not read the permission: ${error.message}`);
  return data === true;
}
