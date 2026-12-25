import { NextResponse } from 'next/server';
import { logApiKey } from '@/lib/activity-log/connections';
import { createClient } from '@/lib/supabase/server';

/** Open while the workspace is read-only: revoking a key takes back access. */
export async function DELETE(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  // Only a live key: revoking one again keeps when it was first revoked.
  const { data, error } = await supabase
    .from('api_keys')
    .update({ revoked_at: new Date().toISOString() })
    .eq('id', id)
    .eq('user_id', user.id)
    .is('revoked_at', null)
    .select('id, name')
    .maybeSingle();

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  if (data) await logApiKey('revoked', { id: data.id, name: data.name, userId: user.id });

  return NextResponse.json({ ok: true });
}
