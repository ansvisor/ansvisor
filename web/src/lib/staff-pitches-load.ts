import { isUuid } from '@/lib/staff-accounts';
import {
  STAFF_PITCH_COLUMNS,
  STAFF_PITCH_ROWS,
  toStaffPitch,
  type StaffPitch,
  type StaffPitchRow,
} from '@/lib/staff-pitches';
import { supabaseAdmin } from '@/lib/supabase/admin';

/** The workspace's pitches for its staff page, newest first. */
export async function loadPitchProjects(organizationId: string): Promise<StaffPitch[]> {
  if (!isUuid(organizationId)) return [];
  const { data, error } = await supabaseAdmin
    .from('brand_pitches')
    .select(STAFF_PITCH_COLUMNS)
    .eq('organization_id', organizationId)
    .order('started_at', { ascending: false })
    .limit(STAFF_PITCH_ROWS);
  if (error) throw new Error(error.message);
  return ((data ?? []) as StaffPitchRow[]).map(toStaffPitch);
}
