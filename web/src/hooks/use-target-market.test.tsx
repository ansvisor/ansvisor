import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const readSiteLanguage = vi.hoisted(() => vi.fn());
vi.mock('@/lib/ai-brand-setup', () => ({ readSiteLanguage }));

const { READ_SITE_MS, useTargetMarket } = await import('./use-target-market');

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

beforeEach(() => {
  vi.useFakeTimers();
  readSiteLanguage.mockReset().mockResolvedValue(null);
});
afterEach(() => vi.useRealTimers());

it('follows the website, then the country picked, and leaves a picked language alone', () => {
  let market!: ReturnType<typeof useTargetMarket>;
  function Probe({ website }: { website: string }) {
    market = useTargetMarket(website);
    return null;
  }
  const root = createRoot(document.createElement('div'));
  const type = (website: string) => act(() => root.render(<Probe website={website} />));
  const now = () => [market.region, market.language];

  type('');
  expect(now()).toEqual(['US', 'en']);
  type('www.owner.com.br');
  expect(now()).toEqual(['BR', 'pt']);
  type('owner.com');
  expect(now()).toEqual(['US', 'en']);
  act(() => market.pickRegion('BR'));
  expect(now()).toEqual(['BR', 'pt']);
  act(() => market.pickLanguage('en'));
  act(() => market.pickRegion('PT'));
  type('owner.de');
  expect(now()).toEqual(['PT', 'en']);
  act(() => root.unmount());
});

it("starts a .com on its page's own language, once typing stops, and never over a pick", async () => {
  readSiteLanguage.mockResolvedValue('tr');
  let market!: ReturnType<typeof useTargetMarket>;
  function Probe({ website, open }: { website: string; open: boolean }) {
    market = useTargetMarket(website, open);
    return null;
  }
  const root = createRoot(document.createElement('div'));
  const show = async (website: string, open = true) => {
    act(() => root.render(<Probe website={website} open={open} />));
    await act(async () => vi.advanceTimersByTimeAsync(READ_SITE_MS));
  };
  const now = () => [market.region, market.language];

  await show('owner');
  await show('owner.com.tr');
  expect(readSiteLanguage).not.toHaveBeenCalled();
  // Saved already: nothing is read, nothing changes.
  await show('owner.com', false);
  expect(now()).toEqual(['US', 'en']);
  await show('https://owner.com/');
  expect(readSiteLanguage.mock.calls).toEqual([['owner.com']]);
  expect(now()).toEqual(['TR', 'tr']);
  act(() => market.pickRegion('US'));
  expect(now()).toEqual(['US', 'en']);
  await show('other.com');
  expect(readSiteLanguage).toHaveBeenCalledTimes(1);
  expect(now()).toEqual(['US', 'en']);
  act(() => root.unmount());
});

it('keeps its start when the site cannot be read', async () => {
  readSiteLanguage.mockRejectedValue(new Error('down'));
  let market!: ReturnType<typeof useTargetMarket>;
  function Probe() {
    market = useTargetMarket('owner.com');
    return null;
  }
  const root = createRoot(document.createElement('div'));
  act(() => root.render(<Probe />));
  await act(async () => vi.advanceTimersByTimeAsync(READ_SITE_MS));
  expect([market.region, market.language]).toEqual(['US', 'en']);
  act(() => root.unmount());
});
