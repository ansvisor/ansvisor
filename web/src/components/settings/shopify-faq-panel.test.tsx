import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '../../../messages/en.json';
import { UpgradeDialogContext } from '@/components/providers/upgrade-gate';
import type { FaqProduct } from '@/lib/shopify-faq-client';

const client = vi.hoisted(() => ({
  listProductFaqs: vi.fn(),
  draftProductFaq: vi.fn(),
  publishProductFaq: vi.fn(),
  updateProductQuestion: vi.fn(),
  deleteProductQuestion: vi.fn(),
}));
vi.mock('@/lib/shopify-faq-client', () => ({ FAQ_PAGE_SIZE: 20, ...client }));
const toast = vi.hoisted(() => ({ error: vi.fn(), success: vi.fn() }));
vi.mock('sonner', () => ({ toast }));

const { ShopifyFaqPanel } = await import('./shopify-faq-panel');

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

/** A Shopify store's product FAQ (#3811): drafted, approved, published to the store. */

let container: HTMLDivElement;
let root: Root;
const openUpgrade = vi.fn();

const BOOT: FaqProduct = {
  id: 'p1',
  title: 'Trail boot',
  url: 'https://acme.example/products/trail-boot',
  questions: [
    { id: 'q1', question: 'Is it waterproof?', answer: 'Yes.', status: 'approved', position: 0 },
    { id: 'q2', question: 'What sizes?', answer: '38 to 46.', status: 'draft', position: 1 },
  ],
};

async function render({ canManage = true, isLocked = false } = {}) {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () => {
    root.render(
      <NextIntlClientProvider locale="en" messages={messages}>
        <UpgradeDialogContext.Provider
          value={{ isLocked, reason: 'ended', adminName: null, openUpgrade }}
        >
          <ShopifyFaqPanel brandId="b1" canManage={canManage} />
        </UpgradeDialogContext.Provider>
      </NextIntlClientProvider>,
    );
  });
}

const button = (label: string) =>
  [...container.querySelectorAll('button')].find(
    (b) => b.textContent?.trim() === label || b.getAttribute('aria-label') === label,
  );

async function click(label: string) {
  await act(async () => button(label)!.click());
}

beforeEach(() => {
  for (const fn of Object.values(client)) fn.mockReset();
  toast.error.mockReset();
  toast.success.mockReset();
  openUpgrade.mockReset();
  client.listProductFaqs.mockResolvedValue({
    ok: true,
    value: { connected: true, total: 1, products: [BOOT] },
  });
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

describe('ShopifyFaqPanel', () => {
  it('lists the products with how many questions are approved and drafted', async () => {
    await render();
    expect(client.listProductFaqs).toHaveBeenCalledWith('b1', { search: '', offset: 0 });
    expect(container.textContent).toContain('Trail boot');
    expect(container.textContent).toContain('1 approved · 1 draft');
  });

  it('approves a draft, and says the store shows it', async () => {
    client.updateProductQuestion.mockResolvedValue({
      ok: true,
      value: {
        product: {
          ...BOOT,
          questions: BOOT.questions.map((q) => ({ ...q, status: 'approved' })),
        },
        publish: { published: true, approved: 2 },
      },
    });
    await render();
    await click('Trail boot1 approved · 1 draft');
    await click('Approve');
    expect(client.updateProductQuestion).toHaveBeenCalledWith('q2', { status: 'approved' });
    expect(toast.success).toHaveBeenCalledWith('Your store shows the approved questions.');
    expect(container.textContent).toContain('2 approved · 0 drafts');
  });

  it('offers to publish again when the store couldn’t be updated', async () => {
    client.updateProductQuestion.mockResolvedValue({
      ok: true,
      value: { product: BOOT, publish: { published: false, code: 'failed' } },
    });
    client.publishProductFaq.mockResolvedValue({
      ok: true,
      value: { product: BOOT, publish: { published: true, approved: 1 } },
    });
    await render();
    await click('Trail boot1 approved · 1 draft');
    await click('Unpublish');
    expect(toast.error).toHaveBeenCalledWith(
      "Saved, but the store couldn't be updated. Choose Publish to try again.",
    );
    await click('Publish');
    expect(client.publishProductFaq).toHaveBeenCalledWith('b1', 'p1');
    expect(button('Publish')).toBeUndefined();
  });

  it('drafts with AI, and opens the plan dialog on a read-only workspace', async () => {
    client.draftProductFaq.mockResolvedValue({ ok: true, value: { product: BOOT, publish: null } });
    await render();
    await click('Draft');
    expect(client.draftProductFaq).toHaveBeenCalledWith('b1', 'p1');
    act(() => root.unmount());
    container.remove();
    await render({ isLocked: true });
    await click('Draft');
    expect(client.draftProductFaq).toHaveBeenCalledTimes(1);
    expect(openUpgrade).toHaveBeenCalledWith('Changing product FAQs needs a plan');
  });

  it('shows members the questions without the buttons that change them', async () => {
    await render({ canManage: false });
    expect(button('Draft')).toBeUndefined();
    await click('Trail boot1 approved · 1 draft');
    expect(container.textContent).toContain('Is it waterproof?');
    expect(button('Approve')).toBeUndefined();
    expect(button('Delete question')).toBeUndefined();
  });
});
