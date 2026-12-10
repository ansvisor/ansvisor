// @vitest-environment node
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '../../../../../../messages/en.json';

/**
 * A draft shared for client approval (00606): the draft with the workspace's
 * white label, a plain notice for a link that doesn't work or is over its
 * request limit, and a failure — not Ansvisor's look — when the kit couldn't
 * be read.
 */

const readSharedDraft = vi.hoisted(() => vi.fn());
const hitShareLink = vi.hoisted(() => vi.fn());
vi.mock('@/lib/content/share-link', () => ({ readSharedDraft, hitShareLink }));
const readReportBranding = vi.hoisted(() => vi.fn());
vi.mock('@/lib/white-label/report-branding', () => ({ readReportBranding }));
vi.mock('@/lib/supabase/admin', () => ({ supabaseAdmin: { tag: 'admin' } }));
vi.mock('next-intl/server', () => ({
  getTranslations:
    async ({ namespace }: { namespace: string }) =>
    (key: string) =>
      namespace
        .split('.')
        .concat(key)
        .reduce<unknown>((node, part) => (node as Record<string, unknown>)[part], messages),
}));
vi.mock('./_shared-draft-view', () => ({ SharedDraftView: () => null }));

const { default: SharedDraftPage, generateMetadata } = await import('./page');
const { SharedDraftView } = await import('./_shared-draft-view');

const TOKEN = 'A'.repeat(32);
const params = Promise.resolve({ token: TOKEN, locale: 'en' });
const shared = {
  linkId: 'l1',
  draftId: 'd1',
  brandId: 'b1',
  organizationId: 'org1',
  title: 'Winter guide',
  html: '<p>Hi</p>',
  expiresAt: '2026-12-31T00:00:00Z',
  answer: null,
};
const t = messages.contentApproval.public;
const escaped = (text: string) => text.replaceAll("'", '&#x27;');

beforeEach(() => {
  readSharedDraft.mockReset();
  hitShareLink.mockReset().mockResolvedValue({ ok: true });
  readReportBranding.mockReset();
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

describe('SharedDraftPage', () => {
  it('shows the draft with its workspace’s white label, and counts the visit', async () => {
    const kit = { companyName: 'Agency', logo: null };
    readSharedDraft.mockResolvedValue(shared);
    readReportBranding.mockResolvedValue(kit);
    const page = await SharedDraftPage({ params });
    expect(page.type).toBe(SharedDraftView);
    expect(page.props).toEqual({
      token: TOKEN,
      title: 'Winter guide',
      html: '<p>Hi</p>',
      expiresAt: '2026-12-31T00:00:00Z',
      answer: null,
      branding: kit,
    });
    expect(readSharedDraft).toHaveBeenCalledWith(TOKEN, { db: { tag: 'admin' } });
    expect(hitShareLink).toHaveBeenCalledWith({ tag: 'admin' }, 'l1');
    expect(readReportBranding).toHaveBeenCalledWith(
      { tag: 'admin' },
      { tag: 'admin' },
      'org1',
      'b1',
    );
  });

  it('says a link that doesn’t work may have expired or been turned off', async () => {
    readSharedDraft.mockResolvedValue(null);
    const html = renderToStaticMarkup(await SharedDraftPage({ params }));
    expect(html).toContain(escaped(t.unavailableTitle));
    expect(hitShareLink).not.toHaveBeenCalled();
    expect(readReportBranding).not.toHaveBeenCalled();
  });

  it('asks to wait when the link is over its request limit', async () => {
    readSharedDraft.mockResolvedValue(shared);
    hitShareLink.mockResolvedValue({ ok: false, retryAfterSeconds: 20 });
    const html = renderToStaticMarkup(await SharedDraftPage({ params }));
    expect(html).toContain(escaped(t.busyTitle));
    expect(html).not.toContain('Winter guide');
  });

  it('shows a failure, not the draft in Ansvisor’s look, when the kit can’t be read', async () => {
    readSharedDraft.mockResolvedValue(shared);
    readReportBranding.mockRejectedValue(new Error('storage down'));
    const html = renderToStaticMarkup(await SharedDraftPage({ params }));
    expect(html).toContain(escaped(t.failedTitle));
  });

  it('is never indexed and never sends its address on', async () => {
    const meta = await generateMetadata({ params });
    expect(meta.robots).toEqual({ index: false, follow: false });
    expect(meta.referrer).toBe('no-referrer');
  });
});
