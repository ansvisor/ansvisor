import { emailDomain, ssoProviderIdOf } from '@/lib/sso';
import { supabaseAdmin } from '@/lib/supabase/admin';

/**
 * "Only company sign-in" (sso_connections.enforce, 00639): must this person
 * sign in through their company instead of the way they did?
 *
 * Yes when their workspace turned it on, their e-mail is on one of its SSO
 * domains, and this session didn't come through SSO. A workspace Admin is
 * never held to it, so the company can always get back in (for example
 * when its identity provider is down or the connection needs changing).
 * People on other domains (an agency, a contractor) keep signing in as
 * before.
 *
 * Read with the admin client: the domains are server only. The workspace id
 * comes from the person's own profile, never from a request.
 */
export async function mustUseSso(
  user: { email?: string | null; app_metadata?: Record<string, unknown> },
  organizationId: string,
  role: string | null | undefined,
): Promise<boolean> {
  if (role === 'admin' || ssoProviderIdOf(user)) return false;
  const domain = emailDomain(user.email ?? '');
  if (!domain) return false;

  const { data: connection, error } = await supabaseAdmin
    .from('sso_connections')
    .select('id')
    .eq('organization_id', organizationId)
    .eq('enforce', true)
    .maybeSingle();
  if (error) {
    // A failed read never locks anyone out.
    console.error('[sso-enforce] Could not read the SSO rule', error);
    return false;
  }
  if (!connection) return false;

  const { data: own, error: domainError } = await supabaseAdmin
    .from('sso_domains')
    .select('domain')
    .eq('connection_id', (connection as { id: string }).id)
    .eq('domain', domain)
    .maybeSingle();
  if (domainError) {
    console.error('[sso-enforce] Could not read the SSO domains', domainError);
    return false;
  }
  return Boolean(own);
}
