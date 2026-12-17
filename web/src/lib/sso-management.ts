/**
 * Supabase Auth's SAML providers, through the Supabase Management API
 * (https://api.supabase.com). Staff add, change and remove a workspace's
 * company sign-in from its account page (lib/actions/staff-sso.ts).
 *
 * Needs SUPABASE_ACCESS_TOKEN (a token of a person or bot allowed on the
 * project) and SUPABASE_PROJECT_REF on the web server, and SAML SSO turned
 * on for the project. Without them nothing is called: the card says SSO
 * isn't set up on this server.
 */

const API = 'https://api.supabase.com/v1';

export type ManagementResult<T> =
  | { ok: true; value: T }
  | { ok: false; reason: 'not_configured' | 'rejected' | 'unreachable'; message?: string };

export interface SamlProviderInput {
  metadataUrl?: string;
  metadataXml?: string;
  domains: string[];
}

function config(): { token: string; ref: string } | null {
  const token = process.env.SUPABASE_ACCESS_TOKEN?.trim();
  const ref = process.env.SUPABASE_PROJECT_REF?.trim();
  return token && ref ? { token, ref } : null;
}

/** True when this server can add company sign-ins. */
export const ssoManagementConfigured = (): boolean => config() !== null;

async function call<T>(
  method: 'POST' | 'PUT' | 'DELETE',
  path: string,
  body?: unknown,
): Promise<ManagementResult<T>> {
  const cfg = config();
  if (!cfg) return { ok: false, reason: 'not_configured' };
  let response: Response;
  try {
    response = await fetch(`${API}/projects/${encodeURIComponent(cfg.ref)}${path}`, {
      method,
      headers: {
        Authorization: `Bearer ${cfg.token}`,
        'Content-Type': 'application/json',
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      cache: 'no-store',
      signal: AbortSignal.timeout(20_000),
    });
  } catch (error) {
    console.error('[sso-management] Supabase Management API unreachable', error);
    return { ok: false, reason: 'unreachable' };
  }
  const text = await response.text();
  if (!response.ok) {
    // The API's own words (e.g. metadata it couldn't read), never the token.
    let message: string | undefined;
    try {
      const parsed = JSON.parse(text) as { message?: unknown; msg?: unknown };
      const raw = parsed.message ?? parsed.msg;
      message = typeof raw === 'string' ? raw.slice(0, 300) : undefined;
    } catch {
      message = undefined;
    }
    console.error('[sso-management]', method, path, response.status, message ?? '');
    return { ok: false, reason: 'rejected', message };
  }
  try {
    return { ok: true, value: (text ? JSON.parse(text) : {}) as T };
  } catch {
    return { ok: true, value: {} as T };
  }
}

const bodyOf = (input: SamlProviderInput) => ({
  ...(input.metadataUrl ? { metadata_url: input.metadataUrl } : {}),
  ...(input.metadataXml ? { metadata_xml: input.metadataXml } : {}),
  domains: input.domains,
});

/** Adds a SAML provider; its id ties it to the workspace. */
export async function createSamlProvider(
  input: SamlProviderInput,
): Promise<ManagementResult<{ id: string }>> {
  const result = await call<{ id?: unknown }>('POST', '/config/auth/sso/providers', {
    type: 'saml',
    ...bodyOf(input),
  });
  if (!result.ok) return result;
  const id = result.value.id;
  return typeof id === 'string'
    ? { ok: true, value: { id } }
    : { ok: false, reason: 'rejected', message: 'No provider id in the reply' };
}

/** Changes a provider's domains, and its metadata when new metadata is given. */
export async function updateSamlProvider(
  id: string,
  input: SamlProviderInput,
): Promise<ManagementResult<null>> {
  const result = await call(
    'PUT',
    `/config/auth/sso/providers/${encodeURIComponent(id)}`,
    bodyOf(input),
  );
  return result.ok ? { ok: true, value: null } : result;
}

/** Removes a provider; one already gone counts as removed. */
export async function deleteSamlProvider(id: string): Promise<ManagementResult<null>> {
  const result = await call('DELETE', `/config/auth/sso/providers/${encodeURIComponent(id)}`);
  if (result.ok) return { ok: true, value: null };
  if (result.reason === 'rejected' && /not found/i.test(result.message ?? '')) {
    return { ok: true, value: null };
  }
  return result;
}
