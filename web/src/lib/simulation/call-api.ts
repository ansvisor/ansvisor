import { createClient } from '@/lib/supabase/server';
import { API_BASE_URL } from '@/config/api';
import { NO_ANSWER, apiFailure, isTransientStatus, type ReadFailure } from '@/lib/api-failure';

export type ApiMethod = 'GET' | 'PUT' | 'POST' | 'DELETE';
type ApiResult<T, R> = { ok: true; data: T } | ReadFailure | { ok: false; failure: R };

/**
 * Calls the simulation's API as the person, for its server actions: the
 * customers' routes or the AI agents'. A failure comes back as a value, and a
 * refusal with words of its own (`refusals`) as its code.
 */
export async function callSimulationApi<T, R extends string>(
  routes: 'simulations' | 'simulation-agents',
  refusals: ReadonlySet<unknown>,
  brandId: string,
  path: string,
  method: ApiMethod,
  body?: unknown,
): Promise<ApiResult<T, R>> {
  const supabase = await createClient();
  const {
    data: { session },
  } = await supabase.auth.getSession();
  if (!session) return { ok: false, failure: 'session', retryable: false };
  try {
    const res = await fetch(
      `${API_BASE_URL}/api/${routes}/${encodeURIComponent(brandId)}/${path}`,
      {
        method,
        headers: {
          Authorization: `Bearer ${session.access_token}`,
          'Content-Type': 'application/json',
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      },
    );
    const data = await res.json().catch(() => ({}));
    if (res.ok) return { ok: true, data: data as T };
    if (refusals.has(data.code)) return { ok: false, failure: data.code as R };
    return {
      ok: false,
      failure: apiFailure(res.status, data),
      retryable: isTransientStatus(res.status),
    };
  } catch {
    return NO_ANSWER;
  }
}
