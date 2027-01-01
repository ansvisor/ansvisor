'use client';

import { useEffect, useSyncExternalStore } from 'react';
import { useTranslations } from 'next-intl';
import { Printer } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { BrandAvatar } from '@/components/brand-avatar';
import { useBrandStore } from '@/stores/use-brand-store';
import { formatDate } from '@/lib/format';

/*
 * A Site Audit report printed or saved as a PDF (#3628), with the browser's
 * own print: no PDF made on the server, no new package. The page marks its
 * report with data-audit-print; globals.css then prints that report alone
 * (no menu, Chat or buttons), every check open, in the light theme.
 */

/** The page's address without its scheme, for the PDF's file name. */
export function printDocumentPage(url: string): string {
  return url.replace(/^https?:\/\//i, '').replace(/\/$/, '');
}

/**
 * While the page prints (the button, or the browser's own Print), in the
 * light theme with every <details> open, under a title that names the page
 * (the PDF's file name); all put back after.
 */
export function usePrintSetup(documentTitle: string | null) {
  useEffect(() => {
    if (!documentTitle) return;
    let restore: (() => void) | null = null;
    const before = () => {
      const root = document.documentElement;
      const wasDark = root.classList.contains('dark');
      const colorScheme = root.style.colorScheme;
      const title = document.title;
      const closed = [
        ...document.querySelectorAll<HTMLDetailsElement>('[data-audit-print] details:not([open])'),
      ];
      if (wasDark) {
        root.classList.remove('dark');
        root.style.colorScheme = 'light';
      }
      closed.forEach((d) => (d.open = true));
      document.title = documentTitle;
      restore = () => {
        if (wasDark) {
          root.classList.add('dark');
          root.style.colorScheme = colorScheme;
        }
        closed.forEach((d) => (d.open = false));
        document.title = title;
      };
    };
    const after = () => {
      restore?.();
      restore = null;
    };
    window.addEventListener('beforeprint', before);
    window.addEventListener('afterprint', after);
    return () => {
      window.removeEventListener('beforeprint', before);
      window.removeEventListener('afterprint', after);
      after();
    };
  }, [documentTitle]);
}

/** The header's "Save PDF": the browser's print window, where Save as PDF is a destination. */
export function PrintReportButton() {
  const t = useTranslations('audit.print');
  return (
    <Button
      variant="outline"
      className="me-1 gap-1.5"
      data-file-button
      title={t('hint')}
      onClick={() => window.print()}
    >
      <Printer className="h-3.5 w-3.5" />
      {t('button')}
    </Button>
  );
}

const noChange = () => () => {};
const todayLabel = () => formatDate(new Date().toISOString());
const noDay = () => null;

/**
 * The printed report's first lines, on paper only: the brand's logo and
 * name, "Site Audit report", when the page was audited and printed.
 */
export function AuditPrintHeader({ brandId, auditedAt }: { brandId: string; auditedAt: string }) {
  const t = useTranslations('audit.print');
  const brand = useBrandStore((s) => s.brands.find((b) => b.id === brandId) ?? null);
  // Today, read in the browser: the server's render would print its own day.
  const printedOn = useSyncExternalStore(noChange, todayLabel, noDay);
  return (
    <div
      data-slot="audit-print-header"
      className="hidden items-center justify-between gap-4 border-b pb-4 print:flex"
    >
      <div className="flex min-w-0 items-center gap-2.5">
        {brand && (
          <BrandAvatar
            logoUrl={brand.logoUrl}
            name={brand.name}
            domains={brand.domains}
            className="h-8 w-8 shrink-0 rounded-md border"
          />
        )}
        <div className="min-w-0">
          {brand && <div className="text-base font-semibold">{brand.name}</div>}
          <div className="text-xs text-muted-foreground">{t('reportTitle')}</div>
        </div>
      </div>
      <div className="shrink-0 text-end text-xs text-muted-foreground">
        <div>{t('audited', { date: formatDate(auditedAt) })}</div>
        {printedOn && <div>{t('printed', { date: printedOn })}</div>}
      </div>
    </div>
  );
}
