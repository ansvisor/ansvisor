import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import en from '@/../messages/en.json';
import tr from '@/../messages/tr.json';
import { BotLogChecker } from './_bot-log-checker';

/** The free AI bot log checker's page (#3837): what a visitor sees, and that their log goes nowhere. */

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
  // Whatever a test did, nothing left the page.
  expect(sent).not.toHaveBeenCalled();
  act(() => root.unmount());
  container.remove();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const show = (locale = 'en', messages: typeof en = en) =>
  act(() =>
    root.render(
      <NextIntlClientProvider locale={locale} messages={messages} timeZone="UTC">
        <BotLogChecker>
          <p>Where is your log file?</p>
        </BotLogChecker>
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
const drop = (content: string, name = 'access.log') =>
  act(() => {
    const event = new Event('drop', { bubbles: true, cancelable: true });
    Object.assign(event, { dataTransfer: { files: [new File([content], name)] } });
    container.querySelector('.border-dashed')!.dispatchEvent(event);
  });
const line = (page: string, agent: string, status = 200) =>
  `203.0.113.9 - - [04/Nov/2026:09:15:00 +0000] "GET ${page} HTTP/1.1" ${status} 10 "-" "${agent}"`;

describe('the free AI bot log checker', () => {
  it('reads the example: the pages bots couldn’t open first, then bots, pages and answers', async () => {
    show();
    act(() => button('Try an example').click());
    await waitFor("AI bots couldn't open 7 of your pages");
    expect(text()).not.toContain('Where is your log file?');
    expect([...container.querySelectorAll('h2')].slice(1).map((h) => h.textContent)).toEqual([
      'Fix these first',
      'Bots that came',
      'Most read pages',
      'What your site answered',
    ]);
    expect(text()).toMatch(/Dec 18\s–\s24, 2026/);
    expect(text()).toContain('Blocked · 3 pages');
    expect(text()).toContain('/shop/cold-brew-kitChatGPT-User, Claude-User · 403 · 22 times');
    expect(text()).toContain('a name can be faked');
    // The example's visitors have an address in the log, and none on the page.
    expect(container.innerHTML).not.toContain('192.0.2');
  });

  it('says a log names no AI bot, and why that may be', async () => {
    show();
    drop(line('/', 'Safari/605.1.15'));
    await waitFor('No AI bots in this file');
    expect(text()).toContain('The file covers a short time');
    expect(text()).toContain('MistralAI-User');
    expect(container.querySelector('a')!.getAttribute('href')).toBe('/tools/robots-txt-builder');
    expect(button('Download')).toBeUndefined();
    act(() => button('Another file').click());
    expect(text()).toContain('Drop your log file here');
  });

  it('says a file isn’t a log, or doesn’t name its visitors, and takes another', async () => {
    show();
    drop('%PDF-1.7', 'visits.pdf');
    await waitFor("visits.pdf isn't an access log");
    expect(container.querySelector('[role=alert]')).not.toBeNull();
    drop('203.0.113.9 - - [04/Nov/2026:09:15:00 +0000] "GET / HTTP/1.1" 200 10');
    await waitFor("access.log doesn't name its visitors");
    drop(line('/', 'GPTBot/1.2'));
    await waitFor('No AI bot is stuck');
    expect(text()).not.toContain('Fix these first');
  });

  it('downloads what it found from the browser, with no formula or address in it', async () => {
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
    drop([line('/ok', 'GPTBot/1.2'), line('=1+1', 'ChatGPT-User/1.0', 404)].join('\n'));
    await waitFor('Fix these first');
    act(() => button('Download').click());
    const list = new TextDecoder().decode(await blobs[0].arrayBuffer());
    expect(list.replace('\uFEFF', '').split('\r\n')).toEqual([
      'Page,Bot,Company,Bot type,Status,Requests,Last visit (UTC),To fix',
      "'=1+1,ChatGPT-User,OpenAI,Answer fetchers,404,1,2026-11-04 09:15:00,Not found",
      '/ok,GPTBot,OpenAI,Training bots,200,1,2026-11-04 09:15:00,',
    ]);
  });

  it('speaks the page’s language', async () => {
    show('tr', tr as unknown as typeof en);
    act(() => button('Örnekle dene').click());
    await waitFor('AI botları 7 sayfanızı açamadı');
    expect(text()).toContain('2.193 satır okundu');
  });
});
