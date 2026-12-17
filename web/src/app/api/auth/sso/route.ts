import { NextResponse, type NextRequest } from 'next/server';
import { normalizeDomain } from '@/lib/sso';
import { supabaseAdmin } from '@/lib/supabase/admin';

/**
 * POST /api/auth/sso — does this e-mail domain sign in with a company
 * account (00639)? The sign-in page asks while someone types their e-mail,
 * so it can swap the password for "Continue with company account". Only the
 * domain is sent, in the body (never the address, never in the URL), and the
 * answer is yes or no: no workspace, provider or person is named.
 */
export async function POST(request: NextRequest) {
  let domain: string | null = null;
  try {
    const body = (await request.json()) as { domain?: unknown };
    domain = typeof body.domain === 'string' ? normalizeDomain(body.domain) : null;
  } catch {
    domain = null;
  }
  if (!domain) return NextResponse.json({ sso: false });

  const { data, error } = await supabaseAdmin
    .from('sso_domains')
    .select('domain')
    .eq('domain', domain)
    .maybeSingle();
  if (error) {
    console.error('[api/auth/sso] Could not read the SSO domains', error);
    return NextResponse.json({ sso: false });
  }
  return NextResponse.json({ sso: Boolean(data) }, { headers: { 'Cache-Control': 'no-store' } });
}
