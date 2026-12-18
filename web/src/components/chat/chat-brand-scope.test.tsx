import { act, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '../../../messages/en.json';
import type { Brand } from '@/types';

/**
 * Chat's lists keep to the brand picked (its chats and the ones about no
 * brand) unless All brands is on, and an open chat about another brand says
 * so, with a new chat for this one.
 */

// An in-memory localStorage for the stores to persist to: the test environment has none.
const memory = new Map<string, string>();
Object.defineProperty(window, 'localStorage', {
  configurable: true,
  value: {
    getItem: (key: string) => memory.get(key) ?? null,
    setItem: (key: string, value: string) => memory.set(key, String(value)),
    removeItem: (key: string) => memory.delete(key),
    clear: () => memory.clear(),
  },
});

vi.mock('@/i18n/navigation', () => ({
  Link: ({ href, children, ...rest }: { href: string; children: ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

const { useBrandStore } = await import('@/stores/use-brand-store');
const { useChatBrandScopeStore } = await import('@/stores/use-chat-brand-scope-store');
const { ChatBrandScopeToggle, OtherBrandChatNote, useChatBrandScope } =
  await import('./chat-brand-scope');

const A = '11111111-1111-4111-8111-111111111111';
const B = '22222222-2222-4222-8222-222222222222';
const brand = (id: string, name: string) => ({ id, name }) as unknown as Brand;

let container: HTMLDivElement;
let root: Root;
function Probe() {
  return <span data-query={useChatBrandScope().query} />;
}
const query = () => container.querySelector('[data-query]')!.getAttribute('data-query');

function render(node: ReactNode) {
  act(() => {
    root.render(
      <NextIntlClientProvider locale="en" messages={messages}>
        {node}
      </NextIntlClientProvider>,
    );
  });
}

beforeEach(() => {
  useBrandStore.setState({ brands: [brand(A, 'Acme'), brand(B, 'Bravo')], activeBrandId: A });
  useChatBrandScopeStore.setState({ allBrands: false });
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

describe('Chat by brand', () => {
  it("asks for the open brand's chats and the workspace's, every brand's with All brands on", () => {
    render(
      <>
        <Probe />
        <ChatBrandScopeToggle />
      </>,
    );
    expect(query()).toBe(`brandId=${A}&workspace=1`);
    const toggle = container.querySelector<HTMLButtonElement>('[data-action="chat.brandScope"]')!;
    expect(toggle.textContent).toBe('All brands');
    act(() => toggle.click());
    expect(query()).toBe('');
    expect(toggle.textContent).toBe('Only Acme');
    expect(toggle.getAttribute('aria-pressed')).toBe('true');
  });

  it('says an open chat is about another brand, with a new chat for this one', () => {
    const onNewChat = vi.fn();
    render(<OtherBrandChatNote chatBrandId={B} onNewChat={onNewChat} />);
    const note = container.querySelector('[data-slot="other-brand-chat"]')!;
    expect(note.textContent).toContain('This chat is about Bravo.');
    act(() => note.querySelector<HTMLButtonElement>('[data-action="chat.newForBrand"]')!.click());
    expect(onNewChat).toHaveBeenCalled();
    // The open brand's own chat, or one about no brand: nothing to say.
    render(<OtherBrandChatNote chatBrandId={A} />);
    expect(container.querySelector('[data-slot="other-brand-chat"]')).toBeNull();
    render(<OtherBrandChatNote chatBrandId={null} />);
    expect(container.querySelector('[data-slot="other-brand-chat"]')).toBeNull();
  });
});
