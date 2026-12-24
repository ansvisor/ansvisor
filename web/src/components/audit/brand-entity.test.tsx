import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import messages from '../../../messages/en.json';
import { BrandEntityFinding, BrandEntityFix, brandEntityEvidence } from './brand-entity';

/**
 * Brand entity in Wikidata on a Site Audit report (#3474): the item found by
 * the brand's domain with its facts beside the page's, the namesakes when
 * none is the brand's, and a fix by case with Wikidata's guidelines.
 */

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

/** As the server's external-signals.js stores it for a warning. */
const FOUND = {
  name: 'Acme',
  domain: 'acme.com',
  match: 'domain',
  qid: 'Q131234567',
  label: 'Acme Outdoor',
  facts: [
    { key: 'website', wikidata: 'acme.com', status: 'ok' },
    { key: 'founded', wikidata: '2012', page: '2014', status: 'differs' },
    { key: 'logo', wikidata: null, status: 'missing' },
    { key: 'x', wikidata: 'acmeoutdoor', page: null, status: 'ok' },
    { key: 'instagram', wikidata: null, page: 'acme', status: 'missing' },
    { key: 'country', wikidata: 'United States', status: 'ok' },
  ],
  wikipedia: { en: true, tr: false },
  comparedWithPage: true,
  differs: 1,
  missing: 2,
  wikidata: { key: 'acme|acme.com|trwiki' },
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
});

function render(evidence: Record<string, unknown>) {
  const parsed = brandEntityEvidence(evidence);
  if (!parsed) throw new Error('no evidence');
  act(() =>
    root.render(
      <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
        <BrandEntityFinding evidence={parsed} />
        <BrandEntityFix evidence={parsed} />
      </NextIntlClientProvider>,
    ),
  );
  return container;
}

const cells = (el: HTMLElement) =>
  [...el.querySelectorAll('li')].map((li) => [li.dataset.status ?? null, li.textContent]);
const links = (el: HTMLElement) =>
  [...el.querySelectorAll('[data-slot="brand-entity-fix"] a')].map((a) => [
    a.textContent,
    a.getAttribute('href'),
  ]);

describe('BrandEntityFinding and BrandEntityFix', () => {
  it('shows the item’s facts beside the page’s, and says what to correct and add', () => {
    const el = render(FOUND);
    const finding = el.querySelector('[data-slot="brand-entity"]')!;
    expect(finding.textContent).toContain(
      'Finding: Wikidata item Q131234567 “Acme Outdoor” lists acme.com as its official website. 1 fact differs from this page and 2 are missing.',
    );
    expect(finding.querySelector('a')!.getAttribute('href')).toBe(
      'https://www.wikidata.org/wiki/Q131234567',
    );
    expect(cells(el)).toEqual([
      ['ok', 'Official websiteacme.com'],
      ['differs', 'Founded2012 · page says 2014'],
      ['missing', 'LogoMissing'],
      ['ok', 'X@acmeoutdoor'],
      ['missing', 'InstagramMissing · page has @acme'],
      ['ok', 'CountryUnited States'],
      [null, 'WikipediaEnglish · no Turkish'],
    ]);
    expect(el.querySelector('[data-slot="brand-entity-fix"] p')!.textContent).toBe(
      'Fix: On the Wikidata item, check the founding date (Wikidata 2012, this page 2014): correct whichever is wrong, and give the Wikidata value a source. Add the logo and the Instagram account. Edit with sources, as Wikidata asks people close to a company to do.',
    );
    expect(links(el)).toEqual([
      ['Open Q131234567 on Wikidata', 'https://www.wikidata.org/wiki/Q131234567'],
      ['Adding sources', 'https://www.wikidata.org/wiki/Help:Sources'],
      ['Conflict of interest', 'https://www.wikidata.org/wiki/Wikidata:Conflict_of_interest'],
    ]);
  });

  it('says the facts agree and gives no fix when nothing is missing or differs', () => {
    const el = render({
      ...FOUND,
      facts: FOUND.facts.map((f) => ({ ...f, status: 'ok', wikidata: f.wikidata ?? true })),
      differs: 0,
      missing: 0,
    });
    expect(el.textContent).toContain('Its facts agree with this page.');
    expect(el.querySelector('[data-slot="brand-entity-fix"]')).toBeNull();
  });

  it('lists the namesakes when no item is the brand’s, and says how to create one', () => {
    const el = render({
      name: 'Acme',
      domain: 'acme.com',
      match: 'none',
      namesakes: [
        { qid: 'Q1758208', label: 'Acme', description: 'fictional company in Looney Tunes' },
        { qid: 'Q2826398', label: 'Acme', description: 'city in Washington, United States' },
      ],
    });
    expect(el.querySelector('[data-slot="brand-entity"]')!.textContent).toBe(
      'Finding: No Wikidata item lists acme.com as its official website. 2 items have similar names, but none is this brand: Q1758208 (fictional company in Looney Tunes), Q2826398 (city in Washington, United States).',
    );
    expect(el.textContent).toContain('official website (https://acme.com)');
    expect(links(el).map(([label]) => label)).toEqual([
      'Notability policy',
      'How to create an item',
      'Conflict of interest',
    ]);
  });

  it('asks whether an item with the brand’s name but another website is the brand', () => {
    const el = render({
      name: 'Acme',
      domain: 'acme.com',
      match: 'name',
      qid: 'Q987654',
      label: 'Acme',
      website: 'acme.co.uk',
    });
    expect(el.textContent).toContain(
      'Wikidata item Q987654 “Acme” has the brand’s name, but its official website is acme.co.uk, not acme.com.',
    );
    expect(el.textContent).toContain(
      'If Q987654 is this brand, add https://acme.com as its official website, with a source. If it isn’t, create an item for Acme.',
    );
  });

  it('reads an audit from before the domain match as none, so the rubric’s words show', () => {
    expect(brandEntityEvidence({ qid: 'Q1', label: 'Acme', description: 'x' })).toBeNull();
    expect(brandEntityEvidence({ matches: 0 })).toBeNull();
    expect(brandEntityEvidence({ error: 'wikidata 503' })).toBeNull();
  });
});
