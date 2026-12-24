import { NextResponse } from 'next/server';
import { deleteTopic } from '@/lib/actions/topic';
import { createClient } from '@/lib/supabase/server';
import { failedCallResponse, writeRefusal } from '@/lib/subscription-guard';
import { isUuid } from '@/lib/user-brand-state';

/**
 * DELETE /api/topics/{id}
 *
 * A topic deleted on Prompts › Topics whose Undo window was cut short: the
 * person left the tab, or closed, reloaded or left the page. A route, not the
 * server action alone, so the page can send it with keepalive as it closes.
 * deleteTopic checks the role (admins and managers) as it does from the tab.
 */
export async function DELETE(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const refusal = await writeRefusal();
  if (refusal) return refusal;

  const { id } = await params;
  if (!isUuid(id)) return NextResponse.json({ error: 'Not found' }, { status: 404 });

  try {
    await deleteTopic(id);
    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error('[topics] could not delete a topic:', err);
    return failedCallResponse(err);
  }
}
