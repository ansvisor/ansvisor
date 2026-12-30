'use server';

import { z } from 'zod';
import { EDITORS, editableBrand, signedIn } from '@/lib/brand-marks';
import {
  NOTE_COLUMNS,
  noteInput,
  parseBrandNotes,
  type BrandNote,
  type NoteInput,
} from '@/lib/brand-notes';
import { assertWritable } from '@/lib/subscription-guard';
import { invalidateVisibilityCache } from '@/lib/visibility-cache/invalidate';

/**
 * The visibility trend's notes (00800). Written as the signed-in person, so
 * the table's policies keep them to their workspace's Admins and Managers;
 * they are read with the trend's other markers (getInsightsData), whose kept
 * results a write drops.
 */

/** Adds a note to a day, or changes one with its id. Admins and Managers only. */
export async function saveBrandNote(input: NoteInput): Promise<BrandNote> {
  await assertWritable({ brandId: input.brandId });
  const { brandId, id, day, title, body } = noteInput.parse(input);
  const { supabase, user, role, organizationId } = await signedIn();
  if (!EDITORS.has(String(role))) throw new Error('Only Admins and Managers write notes');
  const brand = await editableBrand(supabase, brandId, organizationId);

  const query = id
    ? supabase.from('brand_notes').update({ day, title, body }).eq('id', id).eq('brand_id', brand)
    : supabase.from('brand_notes').insert({
        brand_id: brand,
        organization_id: organizationId,
        day,
        title,
        body,
        created_by: user.id,
      });
  const { data, error } = await query.select(NOTE_COLUMNS).maybeSingle();
  if (error) throw new Error(error.message);
  const [note] = parseBrandNotes(data ? [data] : []);
  if (!note) throw new Error('Note not found');
  await invalidateVisibilityCache(brand);
  return note;
}

/** Deletes a note. Admins and Managers only. */
export async function deleteBrandNote({
  brandId,
  id,
}: {
  brandId: string;
  id: string;
}): Promise<void> {
  await assertWritable({ brandId });
  const note = z.guid().parse(id);
  const { supabase, role, organizationId } = await signedIn();
  if (!EDITORS.has(String(role))) throw new Error('Only Admins and Managers delete notes');
  const brand = await editableBrand(supabase, z.guid().parse(brandId), organizationId);
  const { error } = await supabase
    .from('brand_notes')
    .delete()
    .eq('id', note)
    .eq('brand_id', brand);
  if (error) throw new Error(error.message);
  await invalidateVisibilityCache(brand);
}
