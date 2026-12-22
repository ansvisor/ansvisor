import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '../../../../../../messages/en.json';
import type { SiteTrust } from '@/lib/content/site-trust';
import { UpgradeDialogContext } from '@/components/providers/upgrade-gate';

const getSiteTrust = vi.fn();
vi.mock('@/lib/actions/audits', () => ({
  getSiteTrust: (...args: unknown[]) => getSiteTrust(...args),
}));

vi.mock('@/i18n/navigation', () => ({
  Link: ({ href, ...props }: { href: string } & Record<string, unknown>) => (
    <a href={href} {...props} />
  ),
}));

const { SiteTrustCard } = await import('./_site-trust-card');

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

/** Site trust in Site Audit (CE-043): five checks, each passing or saying what to add. */

const TRUST: SiteTrust = {
  checks: {
    about: { ok: true, url: 'https://acme.com/about' },
    contact: { ok: true, url: 'https://acme.com/contact' },
    editorial: { ok: false, url: null },
    organizationSchema: { ok: true, url: 'https://acme.com/' },
    authorPages: {
      ok: false,
      authors: [
        { name: 'Ada Lovelace', url: 'https://acme.com/authors/ada-lovelace' },
        { name: 'Bob Stone', url: null },
      ],
    },
  },
  score: 3,
  checkedAt: '2026-10-23T12:00:00.000Z',
};

let container: HTMLDivElement;
let root: Root;
const openUpgrade = vi.fn();

beforeEach(() => {
  getSiteTrust.mockReset().mockResolvedValue(TRUST);
  openUpgrade.mockReset();
  container = document.createElement('div');
  root = createRoot(container);
});
afterEach(() => act(() => root.unmount()));

async function render(now?: Date, isLocked = false) {
  await act(async () => {
    root.render(
      <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC" now={now}>
        <UpgradeDialogContext.Provider
          value={{ isLocked, reason: 'ended', adminName: null, openUpgrade }}
        >
          <SiteTrustCard brandId="b1" />
        </UpgradeDialogContext.Provider>
      </NextIntlClientProvider>,
    );
  });
}

const rows = () => [...container.querySelectorAll('li')].map((li) => li.textContent);
const checkAgain = () =>
  [...container.querySelectorAll('button')].find((b) => b.textContent === 'Check again')!;

describe('SiteTrustCard', () => {
  it('shows the score and each check, with its page or what to add', async () => {
    await render();
    expect(getSiteTrust).toHaveBeenCalledWith('b1', false);
    expect(container.querySelector('#site-trust')!.textContent).toContain('Site trust 3/5');
    expect(rows()).toEqual([
      'About page · passesFound on your site.Open',
      'Contact page · passesFound on your site.Open',
      'Editorial policy · missingAdd a page on how you write and check content, at /editorial-policy.',
      'Organization schema on the home page · passesYour home page names your organization in its JSON-LD.Open',
      'Author pages · missingNo page found for: Bob Stone. Add one for each, such as /authors/their-name.',
    ]);
    expect(container.querySelector('a')!.getAttribute('href')).toBe('https://acme.com/about');
  });

  it('reads it again on Check again', async () => {
    await render();
    const again = [...container.querySelectorAll('button')].find(
      (b) => b.textContent === 'Check again',
    )!;
    await act(async () => again.click());
    expect(getSiteTrust).toHaveBeenLastCalledWith('b1', true);
  });

  it('holds Check again for 10 minutes after a read, and says until when', async () => {
    await render(new Date('2026-10-23T12:04:00.000Z'));
    expect(checkAgain().disabled).toBe(true);
    expect(container.textContent).toContain('You can check again at 12:10 PM.');
    expect(checkAgain().getAttribute('aria-describedby')).toBe('site-trust-recheck');
  });

  it("says the site didn't answer on the rows a partial read leaves failing", async () => {
    getSiteTrust.mockResolvedValue({ ...TRUST, complete: false });
    await render(new Date('2026-10-23T12:04:00.000Z'));
    expect(rows()).toEqual([
      'About page · passesFound on your site.Open',
      'Contact page · passesFound on your site.Open',
      "Editorial policy · not readYour site didn't answer; checking again in a few minutes.",
      'Organization schema on the home page · passesYour home page names your organization in its JSON-LD.Open',
      "Author pages · not readYour site didn't answer; checking again in a few minutes.",
    ]);
  });

  it('says a bot wall turned the read away, apart from a site that didn’t answer', async () => {
    getSiteTrust.mockResolvedValue({
      ...TRUST,
      checks: { ...TRUST.checks, editorial: { ok: false, url: null, walled: true } },
      complete: false,
    });
    await render(new Date('2026-10-23T12:04:00.000Z'));
    expect(rows()[2]).toBe(
      'Editorial policy · blockedYour site’s bot protection turned our reader away, so this wasn’t read. Let AnsvisorBot in',
    );
    expect(
      container.querySelector<HTMLAnchorElement>('[data-action="siteTrust.letAnsvisorIn"]')?.href,
    ).toBe('https://docs.ansvisor.com/guides/ansvisor-bot#allow-ansvisorbot');
    // Only the walled row: the other unread one didn't answer.
    expect(rows()[4]).toContain("Your site didn't answer");
  });

  it("says a brand without authors isn't counted, on a partial read too", async () => {
    getSiteTrust.mockResolvedValue({
      ...TRUST,
      checks: { ...TRUST.checks, authorPages: { ok: false, authors: [] } },
      complete: false,
    });
    await render(new Date('2026-10-23T12:04:00.000Z'));
    expect(rows()[4]).toContain('No authors set for this brand');
  });

  it('reads a partial read again once the 10 minutes are over', async () => {
    vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] });
    try {
      vi.setSystemTime(new Date('2026-10-23T12:04:00.000Z'));
      getSiteTrust.mockResolvedValue({ ...TRUST, complete: false });
      await render();
      expect(getSiteTrust).toHaveBeenCalledTimes(1);

      await act(async () => vi.advanceTimersByTime(5 * 60 * 1000));
      expect(getSiteTrust).toHaveBeenCalledTimes(1);
      getSiteTrust.mockResolvedValue({ ...TRUST, checkedAt: '2026-10-23T12:10:00.000Z' });
      await act(async () => vi.advanceTimersByTime(60 * 1000));
      expect(getSiteTrust).toHaveBeenCalledTimes(2);
      expect(getSiteTrust).toHaveBeenLastCalledWith('b1', false);
      expect(rows()[2]).toContain('Add a page on how you write and check content');
    } finally {
      vi.useRealTimers();
    }
  });

  it('reads nothing again on a read-only workspace: no partial re-read, Check again opens the upgrade dialog', async () => {
    vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] });
    try {
      vi.setSystemTime(new Date('2026-10-23T12:04:00.000Z'));
      getSiteTrust.mockResolvedValue({ ...TRUST, complete: false });
      await render(undefined, true);
      expect(getSiteTrust).toHaveBeenCalledTimes(1);

      await act(async () => vi.advanceTimersByTime(6 * 60 * 1000));
      expect(getSiteTrust).toHaveBeenCalledTimes(1);
      expect(checkAgain().disabled).toBe(false);
      await act(async () => checkAgain().click());
      expect(openUpgrade).toHaveBeenCalledExactlyOnceWith('Checking site trust again needs a plan');
      expect(getSiteTrust).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it("doesn't count author pages for a brand with no authors, and links to where they're set", async () => {
    getSiteTrust.mockResolvedValue({
      ...TRUST,
      checks: { ...TRUST.checks, authorPages: { ok: false, authors: [] } },
    });
    await render();
    expect(container.querySelector('#site-trust')!.textContent).toContain('Site trust 3/4');
    expect(rows()[4]).toBe(
      "Author pages · not countedNo authors set for this brand, so this isn't counted. Pick its default author in Settings › Authors.",
    );
    const link = [...container.querySelectorAll('li')][4].querySelector('a')!;
    expect(link.getAttribute('href')).toBe('/dashboard/settings/authors');
  });

  it("suggests the addresses the site's language uses", async () => {
    getSiteTrust.mockResolvedValue({
      ...TRUST,
      checks: {
        ...TRUST.checks,
        about: { ok: false, url: null, suggest: '/hakkimizda' },
        editorial: { ok: false, url: null, suggest: '/yayin-ilkeleri' },
        authorPages: { ...TRUST.checks.authorPages, suggest: '/yazarlar/bob-stone' },
      },
      score: 2,
    });
    await render();
    expect(rows()[0]).toContain('at /hakkimizda.');
    expect(rows()[2]).toContain('at /yayin-ilkeleri.');
    expect(rows()[4]).toContain('such as /yazarlar/bob-stone.');
  });

  it("says so when it can't be read", async () => {
    getSiteTrust.mockRejectedValue(new Error('boom'));
    vi.spyOn(console, 'error').mockImplementation(() => {});
    await render();
    expect(container.textContent).toContain("Couldn't read your site trust.");
  });

  it('says so when checking again fails, keeping the read', async () => {
    await render();
    getSiteTrust.mockRejectedValue(new Error('boom'));
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const again = [...container.querySelectorAll('button')].find(
      (b) => b.textContent === 'Check again',
    )!;
    await act(async () => again.click());
    expect(container.textContent).toContain("Couldn't check again. The read above still stands.");
    expect(container.textContent).toContain('Site trust 3/5');
  });

  it('scrolls into view when the address asks for it', async () => {
    const scroll = vi.fn();
    Element.prototype.scrollIntoView = scroll;
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => {
      cb(0);
      return 0;
    });
    window.history.replaceState(null, '', '#site-trust');
    document.body.appendChild(container);
    await render();
    expect(scroll).toHaveBeenCalledTimes(1);
    window.history.replaceState(null, '', '#');
    container.remove();
  });
});

describe('SiteTrustCard while it reads', () => {
  it('holds a row’s place for each check, so the lists below don’t move when they come', async () => {
    getSiteTrust.mockReset().mockReturnValue(new Promise(() => {}));
    await render();
    const status = container.querySelector('[role="status"][aria-busy="true"]')!;
    expect(status.textContent).toBe('Reading your site');
    // The rows' own box: as many rows as checks, each with the real row's padding.
    const placeholders = status.querySelectorAll('ul[aria-hidden="true"] > li');
    expect(placeholders).toHaveLength(5);
    expect(placeholders[0].className).toContain('px-3 py-2.5');
  });
});
