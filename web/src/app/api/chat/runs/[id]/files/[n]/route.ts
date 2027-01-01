import { NextResponse } from 'next/server';
import { TRIAL_CLOSED_CODE, trialFilesClosed } from '@/lib/account-trial-room';
import { logAfterAnswer, logExport } from '@/lib/activity-log/usage';
import { chatAppOrigin } from '@/lib/chat/app-origin';
import { exportChatFile, type ChatFileFormat } from '@/lib/chat/file-export';
import { CHAT_IMAGE_FORMATS } from '@/lib/chat/files';
import { readRunFile } from '@/lib/chat/file-store';
import { chatActor, runFailure, runIdOf } from '@/lib/chat/run-api';

type Params = { params: Promise<{ id: string; n: string }> };

export const runtime = 'nodejs';

const FORMATS: readonly ChatFileFormat[] = [
  'md',
  'html',
  'docx',
  'pdf',
  'csv',
  'xlsx',
  // An image, in its own format (W4-08).
  ...CHAT_IMAGE_FORMATS,
];

/**
 * GET /api/chat/runs/{id}/files/{n}?format=
 *
 * Download on an output card (CHAT-06 items 1–4): the run's n-th
 * deliverable, from its file in Files, in a format it offers. Nothing is
 * kept and no AI is used. The person's own chat or one shared with them;
 * anything else is 404.
 */
export async function GET(req: Request, { params }: Params) {
  try {
    const actor = await chatActor();
    if (actor instanceof NextResponse) return actor;
    const { id, n } = await params;
    const runId = runIdOf(id);
    const position = Number.parseInt(n, 10);
    if (!runId || !Number.isInteger(position) || position < 1 || position > 100) {
      return runFailure(404, 'not_found', 'not_found', 'Not found');
    }
    const url = new URL(req.url);
    const format = url.searchParams.get('format') as ChatFileFormat | null;
    if (!format || !FORMATS.includes(format)) {
      return runFailure(400, 'failed', 'invalid', 'Invalid format');
    }
    if (url.searchParams.get('copy') !== '1' && (await trialFilesClosed(actor.organizationId))) {
      return runFailure(403, 'failed', TRIAL_CLOSED_CODE, 'Closed in this trial');
    }
    const file = await readRunFile(actor, runId, position, chatAppOrigin(req));
    if (!file) return runFailure(404, 'not_found', 'not_found', 'Not found');
    const out = await exportChatFile(file, format);
    if (!out) return runFailure(404, 'not_found', 'format', 'Not offered for this file');
    // Copy reads the file as Download does: only Download saves one (#3891).
    if (url.searchParams.get('copy') !== '1') {
      logAfterAnswer(() =>
        logExport({
          organizationId: actor.organizationId,
          brandId: file.brandId ?? null,
          userId: actor.userId,
          kind: 'chat',
          format: format,
        }),
      );
    }
    return new NextResponse(Buffer.from(out.body), {
      headers: {
        'Content-Type': out.contentType,
        'Content-Disposition': `attachment; filename="${out.fileName}"`,
        'Cache-Control': 'private, no-store',
      },
    });
  } catch (error) {
    console.error('[chat/runs] could not download a deliverable:', error);
    return runFailure(500, 'failed', 'failed', 'Failed to download the file');
  }
}
