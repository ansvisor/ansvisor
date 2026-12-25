import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { createTranslator, NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LOCALES } from '@/i18n/locales';
import messages from '../../../messages/en.json';
import type { AgentReadiness, ReadinessCheck, ReadinessLevel } from '@/lib/actions/audits';
import { AgentReadinessCard } from './agent-readiness';

/**
 * The agent readiness level on a Site Audit report (#3832): the level reached,
 * the next level open with what holds it, and every level open on paper.
 */

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

const pass = (key: string, code: string, params?: ReadinessCheck['params']): ReadinessCheck => ({
  key,
  status: 'pass',
  code,
  params,
});
const done = (key: ReadinessLevel['key'], ...checks: ReadinessCheck[]): ReadinessLevel => ({
  key,
  status: 'done',
  checks,
});

const LEVELS: ReadinessLevel[] = [
  done('reachable', pass('robots', 'robots_none'), {
    key: 'answers',
    status: 'warn',
    code: 'answers_refused',
    params: { bots: 'PerplexityBot' },
  }),
  done('findable', pass('indexable', 'index_ok')),
  {
    key: 'readable',
    status: 'open',
    checks: [
      {
        key: 'main-text',
        status: 'fail',
        code: 'text_hidden',
        params: { percent: 62, hidden: 310, words: 500 },
      },
      pass('wall', 'wall_ok'),
    ],
  },
  done(
    'usable',
    pass('form-fields', 'fields_ok', { count: 4, missing: 0 }),
    { key: 'next-step', status: 'na', code: 'not_checked' },
    { key: 'contact', status: 'na', code: 'not_checked' },
  ),
  { key: 'buyable', status: 'na', reason: 'not_sold', checks: [] },
];
const HELD: AgentReadiness = { version: 1, level: 2, of: 4, productUrl: null, levels: LEVELS };

let container: HTMLDivElement;
let root: Root;

const render = (readiness: AgentReadiness) =>
  act(() =>
    root.render(
      <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
        <AgentReadinessCard readiness={readiness} />
      </NextIntlClientProvider>,
    ),
  );
const rows = () => [...container.querySelectorAll('button[aria-expanded]')] as HTMLButtonElement[];
const opened = () => rows().map((b) => b.getAttribute('aria-expanded') === 'true');
const panel = (key: string) => container.querySelector(`#readiness-panel-${key}`)!;

beforeEach(() => {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

describe('AgentReadinessCard', () => {
  it('says the level reached, what holds the next one, and that it isn’t in the score', () => {
    render(HELD);
    expect(container.textContent).toContain('Level 2 of 4');
    expect(container.textContent).toContain('Not in the score');
    expect(container.textContent).toContain(
      "AI agents can reach and find the page but can't read enough of it.",
    );
    expect(container.textContent).toContain('Fix 1 thing to reach Readable');
  });

  it('opens the next level, with each check’s finding and fix', () => {
    render(HELD);
    expect(opened()).toEqual([false, false, true, false, false]);
    expect(panel('readable').textContent).toContain(
      '62% of the main text (310 of 500 words) appears only after JavaScript runs.',
    );
    expect(panel('readable').textContent).toContain('Render the main content on the server');
  });

  it('counts what is to fix, an amber check as done', () => {
    render(HELD);
    expect(rows()[0].textContent).toContain('2 checks done');
    expect(rows()[2].textContent).toContain('1 to fix');
    expect(rows()[4].textContent).toContain("Doesn't apply");
    expect(panel('buyable').textContent).toContain('No products for sale were found on this site');
  });

  it('says rules it couldn’t check in one line', () => {
    render(HELD);
    expect(panel('usable').textContent).toContain("2 rules couldn't be checked on this page");
  });

  it('opens the held level from See, and toggles a level from its row', () => {
    const scroll = vi.fn();
    Element.prototype.scrollIntoView = scroll;
    vi.stubGlobal('requestAnimationFrame', (run: () => void) => run());
    render(HELD);
    act(() => rows()[2].click());
    expect(opened()[2]).toBe(false);
    const see = [...container.querySelectorAll('button')].find((b) => b.textContent === 'See');
    act(() => see?.click());
    expect(opened()[2]).toBe(true);
    expect(scroll).toHaveBeenCalled();
    vi.unstubAllGlobals();
  });

  it('keeps every level for paper, and leaves See off it', () => {
    render(HELD);
    for (const key of ['reachable', 'findable', 'usable', 'buyable']) {
      expect(panel(key).className).toContain('hidden print:block');
    }
    expect(rows().every((b) => b.hasAttribute('data-print-keep'))).toBe(true);
    const see = [...container.querySelectorAll('button')].find((b) => b.textContent === 'See');
    expect(see?.hasAttribute('data-print-keep')).toBe(false);
  });

  it('opens nothing and asks for nothing when every level that applies is reached', () => {
    const levels = LEVELS.map((l) =>
      l.key === 'readable' ? done('readable', pass('wall', 'wall_ok')) : l,
    );
    render({ ...HELD, level: 4, levels });
    expect(container.textContent).toContain('Level 4 of 4');
    expect(container.textContent).toContain(
      'AI agents complete every level that applies to this site.',
    );
    expect(opened()).toEqual([false, false, false, false, false]);
    expect(container.textContent).not.toContain('to reach');
  });

  it('says no level yet when the first one is held', () => {
    const levels = LEVELS.map((l) =>
      l.key === 'reachable'
        ? {
            ...l,
            status: 'open' as const,
            checks: [
              {
                key: 'robots',
                status: 'fail' as const,
                code: 'robots_blocked',
                params: { bots: 'ChatGPT-User' },
              },
            ],
          }
        : l,
    );
    render({ ...HELD, level: 0, levels });
    expect(container.textContent).toContain('Level 0 of 4');
    expect(container.textContent).toContain('None yet');
    expect(container.textContent).toContain("AI agents can't reach this page.");
  });

  it('names the product page a store was checked on, and skips a code it doesn’t know', () => {
    const levels = [
      ...LEVELS.slice(0, 4),
      done('buyable', pass('price', 'price_ok', { value: '€20' }), pass('stock', 'brand_new_code')),
    ];
    render({ ...HELD, of: 5, levels, productUrl: 'https://shop.example/p/1' });
    expect(panel('buyable').textContent).toContain('Checked on https://shop.example/p/1');
    expect(panel('buyable').textContent).toContain('Found: €20.');
    expect(container.textContent).not.toContain('brand_new_code');
  });

  it('words every text in every language without a format error', () => {
    const values = {
      level: 2,
      of: 4,
      count: 3,
      missing: 1,
      percent: 20,
      hidden: 5,
      words: 25,
      bots: 'ChatGPT-User',
      label: 'Buy',
      value: '€20',
      url: 'https://shop.example/',
    };
    type Tree = { [key: string]: Tree | string };
    const keys = (tree: Tree, path = ''): string[] =>
      Object.entries(tree).flatMap(([k, v]) =>
        typeof v === 'string' ? [path + k] : keys(v, `${path}${k}.`),
      );
    for (const locale of LOCALES) {
      const file = JSON.parse(
        readFileSync(join(process.cwd(), `messages/${locale}.json`), 'utf8'),
      ) as { auditReadiness: Tree };
      const t = createTranslator({
        locale,
        messages: file as unknown as typeof messages,
        namespace: 'auditReadiness',
        onError: (error) => {
          throw error;
        },
      });
      for (const key of keys(file.auditReadiness)) {
        expect(t(key as 'title', values as never), `${locale} ${key}`).not.toMatch(/[{}]/);
      }
    }
  });
});
