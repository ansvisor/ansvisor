import { BROWSER_API_BASE_URL } from '@/config/api';
import { apiFailure } from '@/lib/api-failure';
import { createClient } from '@/lib/supabase/client';

/**
 * Content › FAQs (#3867), from the browser through the API
 * (server/src/routes/content-faqs.js): buyers' questions suggested for many
 * of a brand's pages, approved by a person, answered, and sent to the site
 * as a draft. What takes long runs on the server; `listSets` says where each
 * page stands.
 */

export const FAQ_PAGE_TYPES = ['product', 'category', 'service'] as const;
export type FaqPageType = (typeof FAQ_PAGE_TYPES)[number];

export type FaqSetStatus =
  | 'queued'
  | 'measuring'
  | 'review'
  | 'approved'
  | 'ready'
  | 'sending'
  | 'sent'
  | 'published'
  | 'failed';

export interface FaqPageRow {
  id: string | null;
  url: string;
  name: string;
  type: FaqPageType;
  /** Questions the live page answers; null until it was read. */
  existing: number | null;
  status: FaqSetStatus | null;
  setId: string | null;
  publishedSetId: string | null;
}

export interface FaqSource {
  type: 'google' | 'fanout' | 'followup' | 'page' | 'you';
  /** Google's monthly searches, only when measured. */
  volume?: number;
}

export interface FaqItem {
  id: string;
  kind: 'chosen' | 'spare';
  position: number;
  question: string;
  sources: FaqSource[];
  needsInfo: boolean;
  pinned: boolean;
  answer: string | null;
  answerState: 'none' | 'ready' | 'needed';
  answerSource: 'page' | 'catalog' | 'brand' | 'you' | null;
}

export const FAQ_TARGETS = ['shopify', 'webflow', 'framer', 'contentful'] as const;
export type FaqTarget = (typeof FAQ_TARGETS)[number];

export interface FaqSet {
  id: string;
  status: FaqSetStatus;
  error: string | null;
  target: FaqTarget | null;
  externalUrl: string | null;
  jsonLdSent: boolean | null;
  downloadedAt: string | null;
  sentAt: string | null;
  publishedAt: string | null;
  page: { id: string; url: string; name: string; type: FaqPageType; existing: number | null };
  items: FaqItem[];
}

export interface FaqMetric {
  cur: number;
  /** Null when the days before weren't all measured. */
  prev: number | null;
}

export const FAQ_METRICS = ['citations', 'prompts', 'aiVisits', 'googleClicks'] as const;

export interface FaqResults {
  publishedAt: string;
  days: number;
  /** The day the results come, YYYY-MM-DD. */
  readyOn: string;
  results: Record<(typeof FAQ_METRICS)[number], FaqMetric | null> | null;
}

/** Pages one run, one approval or one send takes (the API's MAX_PAGES). */
export const MAX_FAQ_PAGES = 50;
export const FAQ_CHOSEN = 10;
export const FAQ_SPARES = 5;

export const WORKING_ON: readonly FaqSetStatus[] = ['queued', 'measuring', 'approved', 'sending'];

const ERRORS = [
  'session',
  'workspace',
  'forbidden',
  'limit',
  'plan',
  'busy',
  'not_found',
  'faq_limit',
  'open_limit',
  'too_many',
  'invalid_url',
  'other_site',
  'invalid_question',
  'not_in_review',
  'not_ready',
  'full',
  'nothing_ready',
  'failed',
] as const;
export type FaqsError = (typeof ERRORS)[number] | 'subscription';
export type FaqsResult<T> =
  | { ok: true; value: T }
  | {
      ok: false;
      code: FaqsError;
      /** Pages there is still room for, with faq_limit and open_limit. */ remaining?: number;
      /** Pages that may wait at once, with open_limit. */ limit?: number;
    };

async function call<T>(path: string, init: RequestInit = {}): Promise<FaqsResult<T>> {
  try {
    const {
      data: { session },
    } = await createClient().auth.getSession();
    if (!session) return { ok: false, code: 'session' };
    const res = await fetch(`${BROWSER_API_BASE_URL}/api/content-faqs${path}`, {
      ...init,
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${session.access_token}`,
      },
    });
    const body = (await res.json().catch(() => ({}))) as T & {
      code?: string;
      error?: string;
      remaining?: number;
      limit?: number;
    };
    if (res.ok) return { ok: true, value: body };
    // The workspace's AI budget is spent (plan-guard's PlanLimitError).
    if (body.code === 'plan_limit') {
      return { ok: false, code: res.status === 402 ? 'subscription' : 'limit' };
    }
    const general = apiFailure(res.status, body);
    if (general !== 'failed') {
      const known = ERRORS.find((code) => code === body.code);
      return { ok: false, code: general === 'not_found' && known ? known : general };
    }
    const code = ERRORS.find((known) => known === body.code);
    return { ok: false, code: code ?? 'failed', remaining: body.remaining, limit: body.limit };
  } catch (err) {
    console.error('Failed to reach the FAQs API:', err);
    return { ok: false, code: 'failed' };
  }
}

const get = <T>(path: string, query: Record<string, string>) =>
  call<T>(`${path}?${new URLSearchParams(query).toString()}`);
const post = <T>(path: string, body: unknown = {}) =>
  call<T>(path, { method: 'POST', body: JSON.stringify(body) });
const patch = <T>(path: string, body: unknown) =>
  call<T>(path, { method: 'PATCH', body: JSON.stringify(body) });
const of = (id: string) => encodeURIComponent(id);

export const listFaqPages = (
  brandId: string,
  { type, search, offset }: { type: FaqPageType | null; search: string; offset: number },
) =>
  get<{ rows: FaqPageRow[]; total: number; pageSize: number }>('/pages', {
    brandId,
    search,
    offset: String(offset),
    ...(type ? { type } : {}),
  });

export const addFaqPage = (brandId: string, url: string, type: FaqPageType) =>
  post<{ page: Pick<FaqPageRow, 'url' | 'name' | 'type'> }>('/pages', { brandId, url, type });

/** How many questions these pages answer already, read live. */
export const countFaqQuestions = (brandId: string, urls: string[]) =>
  post<{ counts: Record<string, number | null> }>('/pages/check', { brandId, urls });

export const readFaqCounts = (brandId: string) =>
  get<{ counts: Partial<Record<FaqSetStatus, number>> }>('/status', { brandId });

export const listFaqSets = (brandId: string, statuses: readonly FaqSetStatus[]) =>
  get<{ sets: FaqSet[] }>('/sets', { brandId, status: statuses.join(',') });

/** Asks for questions; a page discarded lately gets the ones it had back (`reopened`). */
export const suggestFaqs = (brandId: string, pages: { url: string; type: FaqPageType }[]) =>
  post<{ started: number; reopened: number; busy: number }>('/sets', { brandId, pages });

/** A page's questions put aside before they are approved. */
export const discardFaqs = (brandId: string, id: string) =>
  post<{ ok: true }>(`/sets/${of(id)}/discard`, { brandId });

type ChangedSet = { set: FaqSet | null };
export const editFaqQuestion = (id: string, question: string) =>
  patch<ChangedSet>(`/questions/${of(id)}`, { question });
export const removeFaqQuestion = (id: string) => post<ChangedSet>(`/questions/${of(id)}/remove`);
export const addFaqSpare = (id: string) => post<ChangedSet>(`/questions/${of(id)}/add`);
export const pinFaqQuestion = (id: string, pinned: boolean) =>
  post<ChangedSet>(`/questions/${of(id)}/pin`, { pinned });
export const editFaqAnswer = (id: string, answer: string) =>
  patch<ChangedSet>(`/answers/${of(id)}`, { answer });
export const writeFaqAnswer = (id: string, fact: string) =>
  post<ChangedSet>(`/answers/${of(id)}/write`, { fact });

export const approveFaqs = (brandId: string, ids: string[]) =>
  post<{ approved: number }>('/sets/approve', { brandId, ids });
export const sendFaqs = (brandId: string, ids: string[]) =>
  post<{ sending: number }>('/sets/send', { brandId, ids });
export const checkFaqsLive = (brandId: string, ids: string[]) =>
  post<{ published: number; unread: number }>('/sets/check', { brandId, ids });
export const downloadFaqs = (brandId: string, ids: string[]) =>
  post<{ name: string; html: string }>('/sets/download', { brandId, ids });

/** Where each page's answers can go as a draft; null: download only. */
export const readFaqTargets = (brandId: string) =>
  get<{ targets: Record<string, FaqTarget | null> }>('/targets', { brandId });

export const readFaqResults = (brandId: string, setId: string) =>
  get<FaqResults>('/results', { brandId, setId });
