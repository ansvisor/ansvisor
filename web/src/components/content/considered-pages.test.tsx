import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import messages from '../../../messages/en.json';
import type {
  ConsideredPage,
  ContentOpportunityDecision,
  ContentOpportunitySourceData,
} from '@/types';
import { ConsideredPagesSection } from './considered-pages';
import { TargetPagesCard } from './opportunity-basket';

(
  globalThis as typeof globalThis & {
    IS_REACT_ACT_ENVIRONMENT: boolean;
  }
).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;

async function render(node: React.ReactNode) {
  await act(async () => {
    root.render(
      <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
        {node}
      </NextIntlClientProvider>,
    );
  });
}

beforeEach(() => {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

const page = (over: Partial<ConsideredPage>): ConsideredPage => ({
  url: 'https://example.com/pricing',
  title: 'Pricing',
  aiCitations: 1200,
  gaSessions: 1,
  lastmod: null,
  reason: 'A pricing page: it never compares trackers.',
  ...over,
});

const considered: ConsideredPage[] = [
  page({}),
  page({ url: 'https://example.com/vs', title: 'A vs B', chosen: true, reason: null }),
  page({ url: 'javascript:alert(1)', title: 'Odd page', reason: 'Not a real page.' }),
];

async function expand() {
  const toggle = container.querySelector('[data-testid="considered-pages"] button')!;
  await act(async () => (toggle as HTMLButtonElement).click());
}

/** The pages weighed and set aside, on an opportunity's card (#2394). */
describe('ConsideredPagesSection', () => {
  it('lists the pages set aside with their numbers and reasons, collapsed at first', async () => {
    await render(
      <ConsideredPagesSection
        decision="create"
        sourceData={{ consideredPages: considered.filter((p) => !p.chosen) }}
      />,
    );
    const toggle = container.querySelector('[data-testid="considered-pages"] button')!;
    expect(toggle.textContent).toBe('Pages considered (2)');
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect(container.textContent).not.toContain('never compares');

    await expand();
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    expect(container.textContent).toContain('A pricing page: it never compares trackers.');
    expect(container.textContent).toContain('1,200 AI citations · 1 session in the last 30 days');
  });

  it('opens pages in a new tab safely and never links a non-web address', async () => {
    await render(
      <ConsideredPagesSection decision="create" sourceData={{ consideredPages: considered }} />,
    );
    await expand();
    const links = [...container.querySelectorAll('a')];
    expect(links.map((a) => a.getAttribute('href'))).toEqual(['https://example.com/pricing']);
    expect(links[0].getAttribute('target')).toBe('_blank');
    expect(links[0].getAttribute('rel')).toBe('noopener noreferrer');
    // Shown, as text only.
    expect(container.textContent).toContain('Odd page');
    expect(container.querySelector('[href^="javascript"]')).toBeNull();
  });

  it('leaves out the pages the decision acts on', async () => {
    await render(
      <ConsideredPagesSection decision="expand" sourceData={{ consideredPages: considered }} />,
    );
    await expand();
    expect(container.textContent).toContain('Pages considered (2)');
    expect(container.textContent).not.toContain('A vs B');
  });

  it.each<[string, ContentOpportunityDecision, ContentOpportunitySourceData]>([
    ['an older row without the field', 'create', {}],
    ['a list with nothing set aside', 'refresh', { consideredPages: [considered[1]] }],
    ['a decision that does not show it', 'optimize', { consideredPages: considered }],
  ])('shows nothing for %s', async (_name, decision, sourceData) => {
    await render(<ConsideredPagesSection decision={decision} sourceData={sourceData} />);
    expect(container.innerHTML).toBe('');
  });
});

describe('TargetPagesCard', () => {
  it("shows a Create's pages considered, and an older Create's card without them", async () => {
    await render(
      <TargetPagesCard decision="create" sourceData={{ consideredPages: considered }} />,
    );
    expect(container.querySelector('[data-testid="considered-pages"]')).not.toBeNull();

    await render(<TargetPagesCard decision="create" sourceData={{ targetPages: [] }} />);
    expect(container.querySelector('[data-testid="considered-pages"]')).toBeNull();
    expect(container.textContent).toContain('Your Site');
  });
});
