'use server';

import { API_BASE_URL } from '@/config/api';
import { apiFailure, type ApiFailure } from '@/lib/api-failure';
import type { AccessKind, PurchaseWish } from '@/lib/purchase-requests';
import { assertWritable } from '@/lib/subscription-guard';
import { createClient } from '@/lib/supabase/server';

export type PurchaseRequestResult =
  | { ok: true; email: string }
  | { ok: false; failure: ApiFailure | 'too_many' };

/** One request to the API, as the person signed in. */
async function send(brandId: string, wants: object): Promise<PurchaseRequestResult> {
  await assertWritable({ brandId });
  const supabase = await createClient();
  const {
    data: { session },
  } = await supabase.auth.getSession();
  if (!session) return { ok: false, failure: 'session' };
  try {
    const res = await fetch(`${API_BASE_URL}/api/purchase-requests`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${session.access_token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ brandId, ...wants }),
    });
    const data = await res.json().catch(() => ({}));
    if (res.ok) return { ok: true, email: String(data.email ?? '') };
    return {
      ok: false,
      failure: data.code === 'too_many' ? 'too_many' : apiFailure(res.status, data),
    };
  } catch {
    return { ok: false, failure: 'failed' };
  }
}

/**
 * Asks Ansvisor's team for more simulation questions than the plan holds. The
 * API keeps it for the staff Requests page and e-mails the team; `email` is
 * where they will reply.
 */
export async function requestSimulationQuestions(
  brandId: string,
  wish: PurchaseWish,
): Promise<PurchaseRequestResult> {
  return send(brandId, {
    kind: 'simulation_questions',
    amount: wish.amount,
    period: wish.period,
    note: wish.note,
  });
}

/** Asks to try an area in early access, the same way. Asked again, nothing new is kept or sent. */
export async function requestEarlyAccess(
  brandId: string,
  area: AccessKind,
): Promise<PurchaseRequestResult> {
  return send(brandId, { kind: area });
}
