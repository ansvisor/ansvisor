import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '../../../../../../../messages/en.json';
import type { FaqItem, FaqSet, FaqSetStatus } from '@/lib/content/faqs-client';

/**
 * Content › FAQs (#3867): pages are picked, their questions approved, the
 * answers checked and sent as drafts. Nothing is answered or sent before the
 * person says so, and a page's result waits for its 30 days.
 */

const api = vi.hoisted(() => ({
  listFaqPages: vi.fn(),
  addFaqPage: vi.fn(),
  countFaqQuestions: vi.fn(),
  readFaqCounts: vi.fn(),
  listFaqSets: vi.fn(),
  suggestFaqs: vi.fn(),
  discardFaqs: vi.fn(),
  editFaqQuestion: vi.fn(),
  removeFaqQuestion: vi.fn(),
  addFaqSpare: vi.fn(),
  pinFaqQuestion: vi.fn(),
  editFaqAnswer: vi.fn(),
  writeFaqAnswer: vi.fn(),
  approveFaqs: vi.fn(),
  sendFaqs: vi.fn(),
  checkFaqsLive: vi.fn(),
  downloadFaqs: vi.fn(),
  readFaqTargets: vi.fn(),
  readFaqResults: vi.fn(),
}));
vi.mock('@/lib/content/faqs-client', async (load) => ({ ...(await load<object>()), ...api }));
const role = vi.hoisted(() => ({ canManage: true }));
vi.mock('@/hooks/use-user-role', () => ({ useUserRole: () => role }));
let remaining = 16;
vi.mock('@/lib/actions/content', () => ({
  getContentUsage: vi.fn(async () => ({
    periodEnd: '2027-01-14T00:00:00Z',
    opportunities: {
      used: 50 - remaining,
      limit: 50,
      remaining,
      perRequest: 5,
      faqs: { used: 1, pages: 3 },
      faqPagesPerContent: 3,
    },
  })),
}));
vi.mock('@/stores/use-brand-store', () => ({
  useBrandStore: (pick: (s: object) => unknown) => pick({ activeBrandId: 'b1' }),
}));
vi.mock('@/components/content/content-header', () => ({ ContentHeader: () => null }));
vi.mock('@/i18n/navigation', () => ({ useRouter: () => ({ push: vi.fn() }) }));
const toast = vi.hoisted(() => ({
  success: vi.fn(),
  error: vi.fn(),
  info: vi.fn(),
  warning: vi.fn(),
}));
vi.mock('sonner', () => ({ toast }));

import ContentFaqsPage from './page';

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

const t = messages.content.faqs;
const ok = <T,>(value: T) => ({ ok: true as const, value });
const page = {
  id: 'p1',
  url: 'https://brewline.example/products/house-blend',
  name: 'House Blend',
  type: 'product' as const,
  existing: 0,
};
const item = (id: string, over: Partial<FaqItem> = {}): FaqItem => ({
  id,
  kind: 'chosen',
  position: 0,
  question: `Question ${id}?`,
  sources: [{ type: 'page' }],
  needsInfo: false,
  pinned: false,
  answer: null,
  answerState: 'none',
  answerSource: null,
  ...over,
});
const set = (status: FaqSetStatus, items: FaqItem[], over: Partial<FaqSet> = {}): FaqSet => ({
  id: 's1',
  status,
  error: null,
  target: null,
  externalUrl: null,
  jsonLdSent: null,
  downloadedAt: null,
  sentAt: null,
  publishedAt: null,
  page,
  items,
  ...over,
});

let root: Root;
let container: HTMLDivElement;
beforeEach(() => {
  role.canManage = true;
  window.scrollTo = vi.fn();
  for (const fn of Object.values(api)) fn.mockResolvedValue(ok({}));
  api.readFaqCounts.mockResolvedValue(ok({ counts: {} }));
  api.countFaqQuestions.mockResolvedValue(ok({ counts: {} }));
  api.readFaqTargets.mockResolvedValue(ok({ targets: { s1: 'webflow' } }));
  api.listFaqPages.mockResolvedValue(
    ok({
      rows: [{ ...page, status: null, setId: null, publishedSetId: null }],
      total: 1,
      pageSize: 25,
    }),
  );
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.clearAllMocks();
});

async function open(query = '') {
  window.history.replaceState(null, '', `/dashboard/content/faqs${query}`);
  await act(async () => {
    root.render(
      <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
        <ContentFaqsPage />
      </NextIntlClientProvider>,
    );
  });
  await act(async () => {});
}
const button = (name: string) =>
  [...container.querySelectorAll('button')].find(
    (b) => b.textContent === name || b.getAttribute('aria-label') === name,
  )!;
const click = (el: HTMLElement) => act(async () => el.click());

describe('Content › FAQs', () => {
  it('suggests questions for the ticked pages, and only then', async () => {
    api.listFaqSets.mockResolvedValue(ok({ sets: [] }));
    api.suggestFaqs.mockResolvedValue(ok({ started: 1, reopened: 0, busy: 0 }));
    await open();
    expect(container.textContent).toContain('House Blend');
    expect(button(t.pages.suggest).disabled).toBe(true);
    await click(container.querySelector<HTMLElement>('[aria-label="Select House Blend"]')!);
    await click(button(t.pages.suggest));
    expect(api.suggestFaqs).toHaveBeenCalledWith('b1', [{ url: page.url, type: 'product' }]);
    expect(window.location.search).toContain('step=questions');
  });

  it('names the page, marks what it cannot answer, and approves on a click', async () => {
    api.listFaqSets.mockResolvedValue(
      ok({
        sets: [
          set('review', [
            item('a', { needsInfo: true, sources: [{ type: 'google', volume: 1900 }] }),
            item('b', { kind: 'spare' }),
          ]),
        ],
      }),
    );
    api.approveFaqs.mockResolvedValue(ok({ approved: 1 }));
    await open('?step=questions');
    expect(container.querySelector('h2')!.textContent).toBe('House Blend');
    expect(container.textContent).toContain('1,900 a month');
    expect(container.textContent).toContain(t.sources.page);
    expect(container.textContent).toContain(t.questions.needsInfo);
    expect(container.textContent).toContain('Uses 1 of your 16 content pieces left this month');
    expect(container.textContent).not.toContain('Resets');
    expect(api.approveFaqs).not.toHaveBeenCalled();
    await click(button(t.questions.approve));
    expect(api.approveFaqs).toHaveBeenCalledWith('b1', ['s1']);
  });

  it('says when the content allowance renews once it is used up', async () => {
    api.listFaqSets.mockResolvedValue(ok({ sets: [set('review', [item('a')])] }));
    remaining = 0;
    await open('?step=questions');
    remaining = 16;
    expect(container.textContent).toContain(
      '0 content pieces left this month\u00a0· Resets Jan 14',
    );
  });

  it('puts a page’s questions aside', async () => {
    api.listFaqSets.mockResolvedValue(ok({ sets: [set('review', [item('a')])] }));
    await open('?step=questions');
    api.listFaqSets.mockResolvedValue(ok({ sets: [] }));
    await click(button(t.questions.discard));
    expect(api.discardFaqs).toHaveBeenCalledWith('b1', 's1');
    expect(container.textContent).toContain(t.questions.empty);
  });

  it('asks for a missing fact, says it goes as a draft, and sends on a click', async () => {
    api.listFaqSets.mockResolvedValue(
      ok({
        sets: [
          set('ready', [
            item('a', { answer: 'It is light.', answerState: 'ready', answerSource: 'page' }),
            item('b', { answerState: 'needed' }),
          ]),
        ],
      }),
    );
    api.sendFaqs.mockResolvedValue(ok({ sending: 1 }));
    await open('?step=answers');
    expect(container.textContent).toContain('It is light.');
    expect(container.textContent).toContain(t.answers.needed);
    expect(container.textContent).toContain(t.answers.asDraft);
    expect(container.textContent).toContain(t.goesTo.webflow);
    await click(button(t.answers.send));
    expect(api.sendFaqs).toHaveBeenCalledWith('b1', ['s1']);
  });

  it('offers the download alone where no site takes a draft', async () => {
    api.readFaqTargets.mockResolvedValue(ok({ targets: { s1: null } }));
    api.listFaqSets.mockResolvedValue(
      ok({ sets: [set('ready', [item('a', { answer: 'Yes.', answerState: 'ready' })])] }),
    );
    await open('?step=answers');
    expect(container.textContent).toContain(t.goesTo.none);
    expect(button(t.download)).toBeTruthy();
    expect(button(t.answers.send)).toBeUndefined();
  });

  it('says when the results come until 30 days have passed', async () => {
    api.listFaqSets.mockResolvedValue(
      ok({
        sets: [
          set('published', [item('a', { answer: 'Yes.', answerState: 'ready' })], {
            publishedAt: '2026-12-20T10:00:00Z',
          }),
        ],
      }),
    );
    api.readFaqResults.mockResolvedValue(
      ok({ publishedAt: '2026-12-20T10:00:00Z', days: 30, readyOn: '2027-01-20', results: null }),
    );
    await open('?step=result&set=s1');
    expect(container.textContent).toContain('when 30 days have passed');
    expect(container.textContent).not.toContain(t.metrics.citations);
  });

  it('gives a person who cannot manage content nothing to press', async () => {
    role.canManage = false;
    api.listFaqSets.mockResolvedValue(ok({ sets: [set('review', [item('a')])] }));
    await open('?step=questions');
    expect(container.textContent).toContain('Question a?');
    expect(button(t.questions.approve)).toBeUndefined();
    expect(button(t.questions.approveAll)).toBeUndefined();
  });
});
