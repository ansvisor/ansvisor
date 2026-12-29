import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it } from 'vitest';
import { useTargetMarket } from './use-target-market';

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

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
