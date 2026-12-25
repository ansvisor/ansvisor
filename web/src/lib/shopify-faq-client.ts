import { BROWSER_API_BASE_URL } from '@/config/api';
import { apiFailure } from '@/lib/api-failure';
import { createClient } from '@/lib/supabase/client';

/**
 * A Shopify store's product FAQ (#3811), from the browser through the API
 * (server/src/routes/shopify-faq.js): the questions the Ansvisor theme
 * extension shows on the store's product pages. Ansvisor drafts them, a
 * person edits and approves them, and only approved ones reach the store.
 */

export type FaqStatus = 'draft' | 'approved';

export type ProductQuestion = {
  id: string;
  question: string;
  answer: string;
  status: FaqStatus;
  position: number;
};

export type FaqProduct = {
  id: string;
  title: string;
  url: string | null;
  questions: ProductQuestion[];
};

export type FaqList = { connected: boolean; total: number; products: FaqProduct[] };

/** Whether the store has the product's approved questions now, or why not. */
export type FaqPublish =
  | { published: true; approved: number }
  | { published: false; code: 'off' | 'disconnected' | 'refused' | 'failed' };

export type FaqError =
  | 'session'
  | 'workspace'
  | 'subscription'
  | 'forbidden'
  | 'limit'
  | 'busy'
  | 'not_found'
  | 'nothing_drafted'
  | 'full'
  | 'failed';

export type FaqResult<T> = { ok: true; value: T } | { ok: false; code: FaqError };

const KNOWN: readonly FaqError[] = ['nothing_drafted', 'full', 'not_found'];

/** Products a page of the list shows (the API's PAGE_SIZE). */
export const FAQ_PAGE_SIZE = 20;

async function call<T>(path: string, init: RequestInit = {}): Promise<FaqResult<T>> {
  try {
    const {
      data: { session },
    } = await createClient().auth.getSession();
    if (!session) return { ok: false, code: 'session' };
    const res = await fetch(`${BROWSER_API_BASE_URL}/api/catalog/shopify/faq${path}`, {
      ...init,
      headers: {
        ...init.headers,
        'Content-Type': 'application/json',
        Authorization: `Bearer ${session.access_token}`,
      },
    });
    const body = (await res.json().catch(() => ({}))) as T & { code?: string; error?: string };
    if (res.ok) return { ok: true, value: body };
    const known = KNOWN.find((c) => c === body.code);
    if (known) return { ok: false, code: known };
    // The workspace's AI budget is spent (plan-guard's PlanLimitError).
    if (res.status === 429 && body.code === 'plan_limit') return { ok: false, code: 'limit' };
    const general = apiFailure(res.status, body);
    if (general === 'failed' && res.status === 403) return { ok: false, code: 'forbidden' };
    return {
      ok: false,
      code:
        general === 'session' ||
        general === 'workspace' ||
        general === 'subscription' ||
        general === 'limit' ||
        general === 'busy'
          ? general
          : 'failed',
    };
  } catch (err) {
    console.error('Failed to reach the product FAQ API:', err);
    return { ok: false, code: 'failed' };
  }
}

/** A page of the brand's Shopify products with their questions. */
export function listProductFaqs(
  brandId: string,
  { search = '', offset = 0 }: { search?: string; offset?: number } = {},
): Promise<FaqResult<FaqList>> {
  const query = new URLSearchParams({ brandId, search, offset: String(offset) });
  return call<FaqList>(`?${query.toString()}`, { method: 'GET' });
}

type ProductAnswer = { product: FaqProduct; publish: FaqPublish | null };

/** New draft questions for a product, written by AI. */
export function draftProductFaq(brandId: string, productId: string) {
  return call<ProductAnswer>('/draft', {
    method: 'POST',
    body: JSON.stringify({ brandId, productId }),
  });
}

/** The product's approved questions written to the store again. */
export function publishProductFaq(brandId: string, productId: string) {
  return call<ProductAnswer>('/publish', {
    method: 'POST',
    body: JSON.stringify({ brandId, productId }),
  });
}

/** A question edited, approved or taken off the store. */
export function updateProductQuestion(
  id: string,
  patch: Partial<Pick<ProductQuestion, 'question' | 'answer' | 'status'>>,
) {
  return call<ProductAnswer>(`/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: JSON.stringify(patch),
  });
}

/** A question removed. */
export function deleteProductQuestion(id: string) {
  return call<ProductAnswer>(`/${encodeURIComponent(id)}`, { method: 'DELETE' });
}
