import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '../../../../../../../messages/en.json';
import type { getThisMonthWork } from '@/lib/actions/insights-this-month';
import { NewBrandStrip } from './_new-brand-strip';
import { useValueCardsEarly } from './_value-cards';

(
  globalThis as typeof globalThis & {
    IS_REACT_ACT_ENVIRONMENT: boolean;
  }
).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock('@/lib/actions/insights-this-month', () => ({ getThisMonthWork: vi.fn() }));
vi.mock('@/lib/actions/user-brand-state', () => ({
  readUserBrandState: vi.fn(),
  hideCard: vi.fn(),
  showCard: vi.fn(),
}));
vi.mock('@/i18n/navigation', () => ({
  Link: ({ href, children }: { href: string; children: React.ReactNode }) => (
    <a href={href}>{children}</a>
  ),
}));

const BRAND = '11111111-1111-4111-8111-111111111111';
const DAY = 24 * 60 * 60 * 1000;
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
});

const render = async (node: React.ReactNode) => {
  await act(async () => {
    root.render(
      <NextIntlClientProvider locale="en" messages={messages}>
        {node}
      </NextIntlClientProvider>,
    );
  });
};

describe('NewBrandStrip', () => {
  it('shows the day of 14, the steps and the way to Action Center', async () => {
    await render(<NewBrandStrip day={3} />);
    const text = container.textContent ?? '';
    expect(text).toContain('3/14');
    expect(text).toContain('Day 3 of 14: your first results are coming in');
    expect(text).toContain('First AI answers in');
    expect(text).toContain('Finish a task in Action Center');
    expect(container.querySelector('a')?.getAttribute('href')).toBe('/dashboard/action-center');
    expect(container.querySelectorAll('li[data-done="true"]')).toHaveLength(1);
  });

  it('never counts past day 14', async () => {
    await render(<NewBrandStrip day={20} />);
    expect(container.textContent).toContain('14/14');
  });
});

function Probe(props: {
  createdAt: string | null;
  isDemo?: boolean;
  read: typeof getThisMonthWork;
}) {
  const day = useValueCardsEarly(BRAND, props.createdAt, props.isDemo, props.read);
  return <span data-testid="day">{day === null ? 'top' : `day ${day}`}</span>;
}

const work = (completed: number) =>
  ({ ok: true, work: { completed } }) as Awaited<ReturnType<typeof getThisMonthWork>>;

describe('useValueCardsEarly', () => {
  it('keeps the cards at the top for an older brand, without a read', async () => {
    const read = vi.fn();
    await render(<Probe createdAt={new Date(Date.now() - 30 * DAY).toISOString()} read={read} />);
    expect(container.textContent).toBe('top');
    expect(read).not.toHaveBeenCalled();
  });

  it('moves the cards down for a new brand with nothing completed', async () => {
    const read = vi.fn().mockResolvedValue(work(0));
    await render(<Probe createdAt={new Date(Date.now() - 2 * DAY).toISOString()} read={read} />);
    expect(container.textContent).toBe('day 3');
    expect(read).toHaveBeenCalledWith(BRAND, expect.objectContaining({ from: expect.any(String) }));
  });

  it('brings the cards up at the first completed action', async () => {
    const read = vi.fn().mockResolvedValue(work(1));
    await render(<Probe createdAt={new Date(Date.now() - 2 * DAY).toISOString()} read={read} />);
    expect(container.textContent).toBe('top');
  });

  it('keeps the demo brand at the top', async () => {
    const read = vi.fn();
    await render(<Probe createdAt={new Date().toISOString()} isDemo read={read} />);
    expect(container.textContent).toBe('top');
  });
});
