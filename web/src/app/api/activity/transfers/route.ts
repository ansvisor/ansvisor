import { z } from 'zod';
import { createClient } from '@/lib/supabase/server';
import { EXPORT_FORMATS, EXPORT_KINDS, TRANSFER_ROWS_MAX } from '@/lib/activity-log/transfers';
import type { ExportFormat } from '@/lib/activity-log/transfers';
import { logExport, logImport } from '@/lib/activity-log/usage';

/**
 * POST /api/activity/transfers — a file the browser built or read itself, for
 * the activity log (#3891, lib/activity-log/note-transfer.ts): what kind, its
 * format, how many rows and the brand. Nothing else is taken: an unknown
 * field is refused, so a file's name or contents can't come along.
 *
 * The person is the session's; the brand is read as them, and must be in
 * their own workspace. Always an empty answer: the browser doesn't wait for it.
 */

const rows = z.number().int().min(0).max(TRANSFER_ROWS_MAX).optional();
const body = z.discriminatedUnion('direction', [
  z.strictObject({
    direction: z.literal('export'),
    brandId: z.guid(),
    kind: z.enum(EXPORT_KINDS),
    format: z.enum(Object.keys(EXPORT_FORMATS) as [ExportFormat, ...ExportFormat[]]),
    rows,
  }),
  z.strictObject({
    direction: z.literal('import'),
    brandId: z.guid(),
    // The other imports are logged where the server saves them.
    kind: z.literal('competitors'),
    rows,
  }),
]);

export async function POST(req: Request) {
  const parsed = body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return new Response(null, { status: 400 });
  const { brandId } = parsed.data;

  try {
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) return new Response(null, { status: 401 });
    const [{ data: brand }, { data: profile }] = await Promise.all([
      supabase.from('brands').select('organization_id').eq('id', brandId).maybeSingle(),
      supabase.from('profiles').select('organization_id').eq('id', user.id).maybeSingle(),
    ]);
    const organizationId = brand?.organization_id as string | null | undefined;
    if (!organizationId || organizationId !== profile?.organization_id) {
      return new Response(null, { status: 404 });
    }
    const who = { organizationId, brandId, userId: user.id, rows: parsed.data.rows };
    if (parsed.data.direction === 'export') {
      await logExport({ ...who, kind: parsed.data.kind, format: parsed.data.format });
    } else {
      await logImport({ ...who, kind: parsed.data.kind });
    }
  } catch (err) {
    console.error('Activity log: could not note a transfer:', err);
  }
  return new Response(null, { status: 204 });
}
