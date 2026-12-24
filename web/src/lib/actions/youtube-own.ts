'use server';

import { z } from 'zod';
import { createClient } from '@/lib/supabase/server';
import { assertWritable } from '@/lib/subscription-guard';
import {
  normalizeYoutubeHandle,
  YOUTUBE_CHANNELS_MAX,
  type YoutubeOwnMarks,
} from '@/lib/citations/youtube';

/**
 * Citations › YouTube, "Mark as ours" (#3535, 00696): the videos a brand
 * marked as its own and its channel handles (a brand may run several). Read and saved as the signed-in
 * person, so the tables' policies keep them to brands they can reach, and
 * writes to their workspace's Admins and Managers. No admin client, and no
 * call to YouTube: the marks are matched against stored citations on read.
 */

export interface YoutubeOwnState extends YoutubeOwnMarks {
  /** Admins and Managers change the marks; everyone else reads them. */
  canEdit: boolean;
}

type Client = Awaited<ReturnType<typeof createClient>>;

/** A database without 00696 yet: no marks, nothing to change. */
const MISSING_TABLE = new Set(['42P01', 'PGRST205']);

const EDITORS = new Set(['admin', 'manager']);

/** More marked videos than any brand has; a read stops here. */
const MARKED_MAX = 2000;

// guid, not uuid: the demo brand's id is made by hand.
const brandInput = z.guid();
const videoInput = z.string().regex(/^[A-Za-z0-9_-]{11}$/);

async function signedIn() {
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
async function editableBrand(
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

/** The brand's marks and whether the person may change them. Reading writes nothing. */
export async function getYoutubeOwnMarks(brandId: string): Promise<YoutubeOwnState> {
  const id = brandInput.parse(brandId);
  const { supabase, role } = await signedIn();
  const [channels, videos] = await Promise.all([
    supabase
      .from('brand_youtube_channels')
      .select('channel_handle')
      .eq('brand_id', id)
      .order('channel_handle', { ascending: true }),
    supabase
      .from('brand_youtube_videos')
      .select('video_id')
      .eq('brand_id', id)
      .order('video_id', { ascending: true })
      .limit(MARKED_MAX),
  ]);
  const canEdit = EDITORS.has(String(role));
  for (const res of [channels, videos]) {
    if (res.error) {
      if (MISSING_TABLE.has(res.error.code)) return { handles: [], videoIds: [], canEdit: false };
      throw new Error(res.error.message);
    }
  }
  return {
    handles: (channels.data ?? []).map((row) => row.channel_handle),
    videoIds: (videos.data ?? []).map((row) => row.video_id),
    canEdit,
  };
}

/** Marks a cited video as the brand's own, or takes the mark off. Admins and Managers only. */
export async function setYoutubeVideoOwn({
  brandId,
  videoId,
  own,
}: {
  brandId: string;
  videoId: string;
  own: boolean;
}): Promise<void> {
  await assertWritable({ brandId });
  const id = brandInput.parse(brandId);
  const video = videoInput.parse(videoId);
  const { supabase, user, role, organizationId } = await signedIn();
  if (!EDITORS.has(String(role))) throw new Error('Only Admins and Managers mark videos');
  const brand = await editableBrand(supabase, id, organizationId);

  const { error } = own
    ? await supabase.from('brand_youtube_videos').upsert(
        {
          brand_id: brand,
          organization_id: organizationId,
          video_id: video,
          created_by: user.id,
        },
        { onConflict: 'brand_id,video_id', ignoreDuplicates: true },
      )
    : await supabase
        .from('brand_youtube_videos')
        .delete()
        .eq('brand_id', brand)
        .eq('video_id', video);
  if (error) throw new Error(error.message);
}

/**
 * Adds one of the brand's channels (`@name`, a name, or a channel address),
 * up to YOUTUBE_CHANNELS_MAX. Answers the handle as stored; adding one the
 * brand has is a no-op. Admins and Managers only.
 */
export async function addYoutubeChannel({
  brandId,
  handle,
}: {
  brandId: string;
  handle: string;
}): Promise<string> {
  await assertWritable({ brandId });
  const id = brandInput.parse(brandId);
  const normalized = normalizeYoutubeHandle(z.string().max(200).parse(handle));
  if (!normalized) throw new Error('Invalid YouTube handle');
  const { supabase, user, role, organizationId } = await signedIn();
  if (!EDITORS.has(String(role))) throw new Error('Only Admins and Managers set channels');
  const brand = await editableBrand(supabase, id, organizationId);

  const { data: kept, error: readError } = await supabase
    .from('brand_youtube_channels')
    .select('channel_handle')
    .eq('brand_id', brand);
  if (readError) throw new Error(readError.message);
  const handles = (kept ?? []).map((row) => row.channel_handle);
  if (handles.includes(normalized)) return normalized;
  if (handles.length >= YOUTUBE_CHANNELS_MAX) throw new Error('Too many YouTube channels');

  const { error } = await supabase.from('brand_youtube_channels').upsert(
    {
      brand_id: brand,
      organization_id: organizationId,
      channel_handle: normalized,
      created_by: user.id,
    },
    { onConflict: 'brand_id,channel_handle', ignoreDuplicates: true },
  );
  if (error) throw new Error(error.message);
  return normalized;
}

/** Removes one of the brand's channels. Admins and Managers only. */
export async function removeYoutubeChannel({
  brandId,
  handle,
}: {
  brandId: string;
  handle: string;
}): Promise<void> {
  await assertWritable({ brandId });
  const id = brandInput.parse(brandId);
  const normalized = normalizeYoutubeHandle(z.string().max(200).parse(handle));
  if (!normalized) throw new Error('Invalid YouTube handle');
  const { supabase, role, organizationId } = await signedIn();
  if (!EDITORS.has(String(role))) throw new Error('Only Admins and Managers set channels');
  const brand = await editableBrand(supabase, id, organizationId);

  const { error } = await supabase
    .from('brand_youtube_channels')
    .delete()
    .eq('brand_id', brand)
    .eq('channel_handle', normalized);
  if (error) throw new Error(error.message);
}
