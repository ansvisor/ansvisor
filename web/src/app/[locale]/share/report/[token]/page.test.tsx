// @vitest-environment node
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '../../../../../../messages/en.json';

/**
 * A shared report's page (00599): the report with the workspace's white
 * label, a plain notice for a link that doesn't work, and a failure — not
 * Ansvisor's look — when the kit couldn't be read.
 */

const readSharedReport = vi.hoisted(() => vi.fn());
vi.mock('@/lib/reports/share-link', () => ({ readSharedReport }));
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
vi.mock('./_shared-report-view', () => ({ SharedReportView: () => null }));

const { default: SharedReportPage, generateMetadata } = await import('./page');
const { SharedReportView } = await import('./_shared-report-view');

const params = Promise.resolve({ token: 'A'.repeat(32), locale: 'en' });
const report = { id: 'r1', brandId: 'b1', title: 'Weekly' };

beforeEach(() => {
  readSharedReport.mockReset();
  readReportBranding.mockReset();
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

describe('SharedReportPage', () => {
  it('shows the report with its workspace’s white label', async () => {
    const kit = { companyName: 'Agency', logo: null };
    readSharedReport.mockResolvedValue({ report, organizationId: 'org1' });
    readReportBranding.mockResolvedValue(kit);
    const page = await SharedReportPage({ params });
    expect(page.type).toBe(SharedReportView);
    expect(page.props).toEqual({ report, branding: kit });
    expect(readReportBranding).toHaveBeenCalledWith(
      { tag: 'admin' },
      { tag: 'admin' },
      'org1',
      'b1',
    );
  });

  it('says a link that doesn’t work may have expired or been turned off', async () => {
    readSharedReport.mockResolvedValue(null);
    const html = renderToStaticMarkup(await SharedReportPage({ params }));
    expect(html).toContain(messages.reportShare.public.unavailableTitle.replace("'", '&#x27;'));
    expect(readReportBranding).not.toHaveBeenCalled();
  });

  it('shows a failure, not the report in Ansvisor’s look, when the kit can’t be read', async () => {
    readSharedReport.mockResolvedValue({ report, organizationId: 'org1' });
    readReportBranding.mockRejectedValue(new Error('storage down'));
    const html = renderToStaticMarkup(await SharedReportPage({ params }));
    expect(html).toContain(messages.reportShare.public.failedTitle.replace("'", '&#x27;'));
  });

  it('is never indexed and never sends its address on', async () => {
    const meta = await generateMetadata({ params });
    expect(meta.robots).toEqual({ index: false, follow: false });
    expect(meta.referrer).toBe('no-referrer');
  });
});
