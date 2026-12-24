import { NextResponse } from 'next/server';
import { z } from 'zod';
import { chatActor, runFailure, runIdOf } from '@/lib/chat/run-api';
import { imageDraftOf } from '@/lib/content/ai-images';
import { MAX_EXPORT_IMAGES, fetchExportImages } from '@/lib/content/export-images';

type Params = { params: Promise<{ id: string }> };

export const runtime = 'nodejs';
export const maxDuration = 30;

const input = z.strictObject({
  urls: z.array(z.string().max(2048)).max(MAX_EXPORT_IMAGES),
});

/**
 * POST /api/content/drafts/{id}/export-images `{ urls }`
 *
 * The draft's images for its Word and HTML export (lib/content/export-images.ts):
 * → 200 `{ ok, images: { [url]: { type, data, width, height } } }`, an image
 * that couldn't be fetched left out. Reads only: nothing is stored or
 * charged, so a read-only workspace exports too. A draft the person can't
 * open is 404.
 */
export async function POST(req: Request, { params }: Params) {
  try {
    const actor = await chatActor();
    if (actor instanceof NextResponse) return actor;
    const id = runIdOf((await params).id);
    const draft = id ? await imageDraftOf(id) : null;
    if (!draft) return runFailure(404, 'not_found', 'not_found', 'Not found');
    const body = input.safeParse(await req.json().catch(() => ({})));
    if (!body.success) return runFailure(400, 'failed', 'invalid', 'Invalid request');
    return NextResponse.json({ ok: true, images: await fetchExportImages(body.data.urls) });
  } catch (error) {
    console.error('[content/export-images] could not fetch the images:', error);
    return runFailure(500, 'failed', 'failed', 'Failed to fetch the images');
  }
}
