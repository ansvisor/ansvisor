import { act, useRef } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '../../messages/en.json';
import { useBrandStore } from '@/stores/use-brand-store';
import { CardImage, CardImageRow, CardImageScope } from './card-image';

/**
 * The button that saves a card as a picture (#3892): where it shows, what its
 * menu offers, and what it hands on. The picture itself is lib/card-image.
 */

const cardToPng = vi.hoisted(() => vi.fn());
vi.mock('@/lib/card-image', () => ({ CARD_SELECTOR: '[data-card]', cardToPng }));
const pictureBranding = vi.hoisted(() => vi.fn());
vi.mock('@/lib/white-label/export-name', () => ({ pictureBranding }));
const files = vi.hoisted(() => ({ saveBlob: vi.fn(), downloadChart: vi.fn() }));
vi.mock('@/lib/download', () => ({
  saveBlob: files.saveBlob,
  downloadsClosed: () => false,
}));
vi.mock('@/lib/chart-export', async (original) => ({
  ...(await original<typeof import('@/lib/chart-export')>()),
  downloadChart: files.downloadChart,
}));
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock('sonner', () => ({ toast }));

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

let container: HTMLDivElement;
let root: Root;
const png = new Blob(['png'], { type: 'image/png' });

beforeEach(() => {
  vi.clearAllMocks();
  cardToPng.mockResolvedValue(png);
  pictureBranding.mockResolvedValue({ footer: true, logo: null });
  useBrandStore.setState({
    brands: [{ id: 'b1', name: 'Acme' }] as never,
    activeBrandId: 'b1',
  });
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  document.body.innerHTML = '';
  vi.unstubAllGlobals();
  Reflect.deleteProperty(navigator, 'clipboard');
});

function TestCard({ chart, range }: { chart?: boolean; range?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  return (
    <div data-card="" id="card">
      <CardImage card="you-vs-rivals" range={range} chartRef={chart ? ref : undefined} />
      <div ref={ref} />
    </div>
  );
}

const show = (node: React.ReactNode) =>
  act(async () =>
    root.render(
      <NextIntlClientProvider locale="en" messages={messages}>
        {node}
      </NextIntlClientProvider>,
    ),
  );
const button = () => container.querySelector<HTMLButtonElement>('button');
const items = () => Array.from(document.querySelectorAll<HTMLElement>('[role="menuitem"]'));
const open = () => act(async () => button()!.click());
async function pick(label: string) {
  await open();
  await act(async () =>
    items()
      .find((el) => el.textContent === label)!
      .click(),
  );
}

/** A browser that can put pictures on the clipboard. */
function withClipboard() {
  const write = vi.fn(async ([item]: { data: Record<string, Promise<Blob>> }[]) => {
    await item.data['image/png'];
  });
  vi.stubGlobal(
    'ClipboardItem',
    class {
      constructor(public data: Record<string, Promise<Blob>>) {}
    },
  );
  Object.defineProperty(navigator, 'clipboard', { value: { write }, configurable: true });
  return write;
}

describe('CardImage', () => {
  it('shows nothing outside a page that names its dates, such as a shared link', async () => {
    await show(<TestCard />);
    expect(button()).toBeNull();
  });

  it('keeps the chart’s own download there', async () => {
    await show(<TestCard chart />);
    expect(button()?.getAttribute('aria-label')).toBe(messages.chartDownload.label);
  });

  it('saves the card it sits on, named after the card, the brand and the day', async () => {
    await show(
      <CardImageScope range="Last 30 days">
        <TestCard />
      </CardImageScope>,
    );
    expect(button()?.getAttribute('aria-label')).toBe(messages.cardImage.label);
    await pick(messages.cardImage.png);
    await vi.waitFor(() => expect(files.saveBlob).toHaveBeenCalled());
    const [card, picture] = cardToPng.mock.calls[0];
    expect(card).toBe(container.querySelector('#card'));
    expect(picture).toMatchObject({ footer: true, logo: null });
    expect(picture.rows(1, 20, 23394)).toBe('Rows 1–20 of 23,394');
    expect(picture.rows(1, 20, '5,000+')).toBe('Rows 1–20 of 5,000+');
    expect(picture.meta).toMatch(/^Acme · Last 30 days · \w+ \d+, \d{4}$/);
    expect(pictureBranding).toHaveBeenCalledWith('b1');
    expect(files.saveBlob).toHaveBeenCalledWith(
      png,
      expect.stringMatching(/^you-vs-rivals-acme-\d{4}-\d{2}-\d{2}\.png$/),
    );
  });

  it('names no brand where the figures are of several, on the workspace’s own kit', async () => {
    await show(
      <CardImageScope range="Client A" brandId={null}>
        <TestCard />
      </CardImageScope>,
    );
    await pick(messages.cardImage.png);
    await vi.waitFor(() => expect(files.saveBlob).toHaveBeenCalled());
    expect(cardToPng.mock.calls[0][1].meta).toMatch(/^Client A · \w+ \d+, \d{4}$/);
    expect(pictureBranding).toHaveBeenCalledWith('b1');
    expect(files.saveBlob.mock.calls[0][1]).toMatch(/^you-vs-rivals-\d{4}-\d{2}-\d{2}\.png$/);
  });

  it('writes a card’s own dates in place of the page’s, or none', async () => {
    await show(
      <CardImageScope range="Last 30 days">
        <TestCard range="" />
      </CardImageScope>,
    );
    await pick(messages.cardImage.png);
    await vi.waitFor(() => expect(cardToPng).toHaveBeenCalled());
    expect(cardToPng.mock.calls[0][1].meta).not.toContain('Last 30 days');
  });

  it('offers a copy only where the browser can copy pictures, and the SVG only on a chart', async () => {
    await show(
      <CardImageScope range="Today">
        <TestCard />
      </CardImageScope>,
    );
    await open();
    expect(items().map((el) => el.textContent)).toEqual([messages.cardImage.png]);
  });

  it('copies the picture, and saves the chart as SVG', async () => {
    const write = withClipboard();
    await show(
      <CardImageScope range="Today">
        <TestCard chart />
      </CardImageScope>,
    );
    await open();
    const { png: save, copy, svg } = messages.cardImage;
    expect(items().map((el) => el.textContent)).toEqual([save, copy, svg]);
    await act(async () => items()[1].click());
    await vi.waitFor(() => expect(toast.success).toHaveBeenCalledWith(messages.cardImage.copied));
    expect(write).toHaveBeenCalledTimes(1);
    await pick(svg);
    await vi.waitFor(() => expect(files.downloadChart).toHaveBeenCalled());
    expect(files.downloadChart.mock.calls[0][1]).toBe('svg');
  });

  it('says so when the picture can’t be made', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    cardToPng.mockRejectedValue(new Error('tainted'));
    await show(
      <CardImageScope range="Today">
        <TestCard />
      </CardImageScope>,
    );
    await pick(messages.cardImage.png);
    await vi.waitFor(() => expect(toast.error).toHaveBeenCalledWith(messages.cardImage.failed));
    expect(files.saveBlob).not.toHaveBeenCalled();
  });

  it('waits while the last filters’ figures are still on screen', async () => {
    await show(
      <CardImageScope range="Today" stale>
        <TestCard />
      </CardImageScope>,
    );
    expect(button()?.disabled).toBe(true);
  });

  it('gives a row of figures one download, and none outside a scope', async () => {
    const row = (
      <CardImageRow card="figures" title="AI Traffic" className="grid">
        <p>1,204</p>
      </CardImageRow>
    );
    await show(<CardImageScope range="Today">{row}</CardImageScope>);
    expect(document.querySelectorAll(`button[aria-label="${button()?.ariaLabel}"]`)).toHaveLength(
      1,
    );
    expect(document.querySelector('[data-card="box"]')?.textContent).toContain('1,204');
    await show(row);
    expect(document.querySelector('[data-card="box"]')).toBeNull();
    expect(document.body.textContent).toContain('1,204');
  });
});
