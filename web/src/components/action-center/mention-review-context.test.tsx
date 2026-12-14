import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '../../../messages/en.json';
import { useBrandStore } from '@/stores/use-brand-store';
import type { Brand } from '@/types';

/**
 * What answers sent from Mentions are about, on the action's drawer: how many
 * and how many negative, and each answer with its tone, none of which shows
 * for a brand whose sentiment staff turned off (00622).
 */

vi.mock('@/i18n/navigation', () => ({
  Link: ({ children, href }: { children: React.ReactNode; href: string }) => (
    <a href={href}>{children}</a>
  ),
}));

const { MentionReviewContext } = await import('./mention-review-context');

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

const payload = {
  mentionCount: 2,
  negativeCount: 1,
  evidence: [
    {
      resultId: 'r1',
      promptText: 'Best espresso beans?',
      platform: 'gemini-web',
      sentiment: 'negative',
      createdAt: '2026-10-16T11:28:00Z',
      excerpt: 'Acme Coffee is pricier.',
    },
  ],
};

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  useBrandStore.setState({ brands: [], activeBrandId: null });
});

function draw() {
  act(() =>
    root.render(
      <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
        <MentionReviewContext payload={payload} />
      </NextIntlClientProvider>,
    ),
  );
}

describe('MentionReviewContext', () => {
  it('says how many were negative, and each answer’s tone', () => {
    draw();
    expect(container.textContent).toContain('2 answers naming your brand · 1 negative');
    expect(container.textContent).toContain('Negative');
  });

  it('shows no sentiment when staff turned the brand’s off (00622)', () => {
    useBrandStore.setState({
      brands: [{ id: 'b1', name: 'Acme Coffee', sentimentEnabled: false } as Brand],
      activeBrandId: 'b1',
    });
    draw();
    expect(container.textContent).toContain('2 answers naming your brand');
    expect(container.textContent).not.toContain('negative');
    expect(container.textContent).not.toContain('Negative');
    expect(container.textContent).toContain('Acme Coffee is pricier.');
  });
});
