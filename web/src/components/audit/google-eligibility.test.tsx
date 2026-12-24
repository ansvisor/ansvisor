import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '../../../messages/en.json';
import turkish from '../../../messages/tr.json';
import type { GoogleEligibility } from '@/lib/actions/audits';
import { GoogleEligibilitySection, type GoogleRecheck } from './google-eligibility';

/**
 * Google AI Overviews & AI Mode eligibility on a Site Audit report: its own
 * section beside the score, each check's findings and fix in the reader's
 * language, "Can't verify" said as such, and Mark fixed reading the page
 * again.
 */

const toast = vi.hoisted(() => ({
  loading: vi.fn(() => 'toast-1'),
  success: vi.fn(),
  warning: vi.fn(),
  error: vi.fn(),
  dismiss: vi.fn(),
}));
vi.mock('sonner', () => ({ toast }));

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

const GROUP: GoogleEligibility = {
  version: 1,
  checkedAt: '2026-12-01T09:00:00.000Z',
  info: ['search_console'],
  checks: [
    {
      key: 'google-indexable',
      status: 'fail',
      findings: [
        { code: 'http_ok', status: 'pass', params: { status: 200 } },
        {
          code: 'meta_noindex',
          status: 'fail',
          params: { source: 'robots', directive: 'noindex' },
        },
      ],
      fixes: [{ key: 'remove_noindex_meta' }],
    },
    {
      key: 'google-snippet',
      status: 'warn',
      findings: [
        { code: 'max_snippet_low', status: 'warn', params: { source: 'header', value: 20 } },
      ],
      fixes: [{ key: 'raise_max_snippet', code: '<meta name="robots" content="max-snippet:-1">' }],
    },
    {
      key: 'google-googlebot-access',
      status: 'warn',
      findings: [
        { code: 'robots_allowed', status: 'pass', params: { group: 'star' } },
        { code: 'cant_verify_refused', status: 'warn', params: { status: 403 } },
      ],
      fixes: [{ key: 'verify_in_search_console' }],
    },
    {
      key: 'google-main-text',
      status: 'pass',
      findings: [{ code: 'main_in_html', status: 'pass', params: { percent: 96 } }],
      fixes: [],
    },
    {
      key: 'google-date-consistency',
      status: 'na',
      findings: [{ code: 'no_dates', status: 'na' }],
      fixes: [],
    },
  ],
};

let container: HTMLDivElement;
let root: Root;

function render(
  props: { recheck?: GoogleRecheck; onChange?: (g: GoogleEligibility) => void } = {},
  locale = 'en',
) {
  act(() => {
    root.render(
      <NextIntlClientProvider
        locale={locale}
        messages={locale === 'tr' ? turkish : messages}
        timeZone="UTC"
      >
        <GoogleEligibilitySection group={GROUP} {...props} />
      </NextIntlClientProvider>,
    );
  });
}

const rows = () => [...container.querySelectorAll('button[aria-expanded]')] as HTMLButtonElement[];
const open = (label: string) =>
  act(() =>
    rows()
      .find((b) => b.textContent?.includes(label))
      ?.click(),
  );

beforeEach(() => {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  for (const fn of Object.values(toast)) fn.mockClear();
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

describe('GoogleEligibilitySection', () => {
  it('shows the group apart from the score, with the Search Console line that isn’t a check', () => {
    render();
    expect(container.textContent).toContain('Google AI Overviews & AI Mode eligibility');
    expect(container.textContent).toContain('Not part of the score');
    expect(container.textContent).toContain(
      'Make sure the site is included in Search Console › generative AI features.',
    );
    expect(rows().map((b) => b.textContent)).toEqual([
      'Indexable',
      'Snippet allowed',
      "Googlebot can read the pageCan't verify",
      "Main text in the page's HTML",
      'Dates agree',
    ]);
  });

  it('opens a check to what it found, what it checks and its fix, with the code to paste', () => {
    render();
    open('Snippet allowed');
    expect(container.textContent).toContain(
      'The X-Robots-Tag header sets max-snippet to 20 characters: AI answers can quote very little of the page.',
    );
    expect(container.textContent).toContain(
      'Remove max-snippet, or set it to no limit, so AI answers can quote enough of the page.',
    );
    expect(container.querySelector('pre')?.textContent).toBe(
      '<meta name="robots" content="max-snippet:-1">',
    );
    expect(container.querySelector('[aria-label="Copy code"]')).not.toBeNull();
  });

  it('says Can’t verify with its reason and Search Console’s URL Inspection', () => {
    render();
    open('Googlebot can read the page');
    expect(container.textContent).toContain(
      "Can't verify: asked as Googlebot, the page answered 403, while Ansvisor's own request got in.",
    );
    expect(container.textContent).toContain('Search Console › URL Inspection');
  });

  it('reads in the reader’s language', () => {
    render({}, 'tr');
    expect(container.textContent).toContain('Google AI Overviews ve AI Mode uygunluğu');
    expect(rows()[0].textContent).toBe('Dizine eklenebilir');
  });

  it('offers Mark fixed only on a failing or warning check, and only when it can read again', () => {
    render();
    open('Indexable');
    expect(container.textContent).not.toContain('Mark fixed');
    render({ recheck: vi.fn() });
    expect(container.textContent).toContain('Mark fixed');
    open('Main text');
    expect(
      [...container.querySelectorAll('button')].filter((b) => b.textContent === 'Mark fixed'),
    ).toHaveLength(1);
  });

  it('reads the page again on Mark fixed and shows what the check says now', async () => {
    const fixed: GoogleEligibility = {
      ...GROUP,
      recheckedAt: '2026-12-01T10:00:00.000Z',
      checks: GROUP.checks.map((c) =>
        c.key === 'google-indexable'
          ? { ...c, status: 'pass', findings: [{ code: 'no_noindex', status: 'pass' }], fixes: [] }
          : c,
      ),
    };
    const recheck = vi.fn(async () => ({ googleEligibility: fixed }));
    const onChange = vi.fn();
    render({ recheck, onChange });
    open('Indexable');
    const button = [...container.querySelectorAll('button')].find(
      (b) => b.textContent === 'Mark fixed',
    );
    await act(async () => button?.click());
    expect(recheck).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenCalledWith(fixed);
    expect(toast.success).toHaveBeenCalledWith('Indexable passes now.', { id: 'toast-1' });
    expect(container.textContent).toContain(
      'No noindex in the robots or googlebot meta tags, or in the X-Robots-Tag header.',
    );
    expect(container.textContent).toContain('Checked again Dec 1');
  });

  it('says a check still fails, and says a page it couldn’t read', async () => {
    const recheck = vi.fn<GoogleRecheck>(async () => ({ googleEligibility: GROUP }));
    render({ recheck });
    open('Indexable');
    const click = () =>
      act(async () =>
        [...container.querySelectorAll('button')]
          .find((b) => b.textContent === 'Mark fixed')
          ?.click(),
      );
    await click();
    expect(toast.warning).toHaveBeenCalledWith('Indexable still fails.', { id: 'toast-1' });

    recheck.mockResolvedValueOnce({ error: 'unreadable', code: 'page_unreadable' });
    await click();
    expect(toast.error).toHaveBeenCalledWith(
      "The page couldn't be read. Try again later, or audit it again.",
      { id: 'toast-1' },
    );

    // Not run (the plan's upgrade dialog instead): nothing said.
    recheck.mockResolvedValueOnce(null);
    toast.error.mockClear();
    await click();
    expect(toast.dismiss).toHaveBeenCalledWith('toast-1');
    expect(toast.error).not.toHaveBeenCalled();
  });
});
