import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import en from '@/../messages/en.json';
import tr from '@/../messages/tr.json';
import { FeedChecker } from './_feed-checker';

/** The free feed checker's page (#3857): what a visitor sees, and that their file goes nowhere. */

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

let container: HTMLDivElement;
let root: Root;
/** Every way a page can send something. */
const sent = vi.fn();
beforeEach(() => {
  sent.mockClear();
  vi.stubGlobal('fetch', sent);
  vi.stubGlobal('XMLHttpRequest', sent);
  vi.stubGlobal('WebSocket', sent);
  vi.stubGlobal('EventSource', sent);
  Object.defineProperty(navigator, 'sendBeacon', { value: sent, configurable: true });
  // jsdom's own Blob can't be read, which every browser's can.
  if (!Blob.prototype.arrayBuffer) {
    Blob.prototype.arrayBuffer = function () {
      return new Promise((resolve) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result as ArrayBuffer);
        reader.readAsArrayBuffer(this);
      });
    };
  }
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

const show = (locale = 'en', messages: typeof en = en) =>
  act(() =>
    root.render(
      <NextIntlClientProvider locale={locale} messages={messages} timeZone="UTC">
        <FeedChecker />
      </NextIntlClientProvider>,
    ),
  );
const button = (name: string) =>
  [...container.querySelectorAll('button')].find((b) => b.textContent === name)!;
const text = () => container.textContent ?? '';
const waitFor = async (words: string) => {
  for (let i = 0; i < 100 && !text().includes(words); i++) {
    await act(() => new Promise<void>((done) => setTimeout(done, 10)));
  }
  expect(text()).toContain(words);
};
const drop = (file: File) =>
  act(() => {
    const event = new Event('drop', { bubbles: true, cancelable: true });
    Object.assign(event, { dataTransfer: { files: [file] } });
    container.querySelector('.border-dashed')!.dispatchEvent(event);
  });

describe('the free feed checker', () => {
  it('checks the example, the whole file’s problems first, and sends nothing', async () => {
    show();
    act(() => button('Try an example').click());
    await waitFor('First, add seller_name');
    expect(text()).toContain('7 products read');
    const heads = [...container.querySelectorAll('h3')].map((h) => h.textContent);
    expect(heads).toEqual(['Whole file', 'Some products', 'Check these, they may be fine']);
    expect(text()).toContain('2 fields have other names at OpenAI');
    expect(text()).toContain('Row 3 · House Blend 1 kg');
    expect(text()).toMatch(/UK\s*GB/);
    expect(text()).toContain('Germany · 24.00 USD');
    expect(text()).toContain('targets only the US for now');
    expect(sent).not.toHaveBeenCalled();
  });

  it('reads a dropped file, says an Excel file is one, and takes another', async () => {
    show();
    drop(new File([new Uint8Array([0x50, 0x4b, 3, 4])], 'products.xlsx'));
    await waitFor('products.xlsx is an Excel or spreadsheet file');
    expect(container.querySelector('[role=alert]')).not.toBeNull();
    drop(
      new File(
        [
          'item_id,title,description,url,brand,seller_name,image_url,availability,price,target_countries\n1,Mug,A mug.,https://a.example/1,B,S,https://a.example/1.jpg,in_stock,9.00 USD,US',
        ],
        'good.csv',
      ),
    );
    await waitFor('Nothing to fix');
    expect(button('Download')).toBeUndefined();
    act(() => button('Another file').click());
    expect(text()).toContain('Drop your feed file here');
    expect(sent).not.toHaveBeenCalled();
  });

  it('downloads the list from the browser, with no formula in it', async () => {
    const blobs: Blob[] = [];
    vi.stubGlobal(
      'URL',
      Object.assign(URL, {
        createObjectURL: (blob: Blob) => (blobs.push(blob), 'blob:x'),
        revokeObjectURL: () => {},
      }),
    );
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    show();
    drop(new File(['id,title,link\n7,=1+1,/x\n8,Mug,https://a.example/8'], 'f.csv'));
    await waitFor('First, add');
    act(() => button('Download').click());
    const list = new TextDecoder().decode(await blobs[0].arrayBuffer());
    expect(list).toContain('Row,ID,Product,Problem,In your file,Write');
    expect(list).toContain('Whole file,,,Missing price,,');
    expect(list).toContain("2,7,'=1+1,Invalid address in url,/x,");
    expect(sent).not.toHaveBeenCalled();
  });

  it('speaks the page’s language', async () => {
    show('tr', tr as unknown as typeof en);
    act(() => button('Örnekle dene').click());
    await waitFor('Önce seller_name ekleyin');
    expect(text()).toContain('Almanya · 24.00 USD');
  });
});
