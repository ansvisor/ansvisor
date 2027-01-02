import { API_BASE_URL } from '@/config/api';

/**
 * Asks the API to tell who asked that the simulation is open for them (POST
 * /api/internal/access-opened, CRON_SECRET auth). Whether it surely went out;
 * never throws. Server only.
 */
export async function askAccessOpenedEmail(requestId: string): Promise<boolean> {
  const secret = process.env.CRON_SECRET;
  if (!secret) return false;
  try {
    const res = await fetch(`${API_BASE_URL}/api/internal/access-opened`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${secret}` },
      body: JSON.stringify({ requestId }),
      cache: 'no-store',
      signal: AbortSignal.timeout(15_000),
    });
    const body = (await res.json().catch(() => null)) as { sent?: boolean } | null;
    return res.ok && body?.sent === true;
  } catch {
    return false;
  }
}
