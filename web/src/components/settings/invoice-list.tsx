'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { Download, AlertCircle, RotateCw } from 'lucide-react';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { intlLocaleOf } from '@/lib/format';

interface Invoice {
  id: string;
  number: string | null;
  date: string | null;
  amount: number;
  currency: string;
  status: string | null;
  pdfUrl: string | null;
}

/**
 * The workspace's Stripe invoices, each with its PDF. `onCount` is told how
 * many there are once they are read (Billing's Invoices tab shows it).
 */
export function InvoiceList({ onCount }: { onCount?: (count: number) => void } = {}) {
  const t = useTranslations('settings');
  const tCommon = useTranslations('common');
  const locale = useLocale();
  const [invoices, setInvoices] = useState<Invoice[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  // The latest `onCount`, so a new one from the page doesn't read the invoices again.
  const countTo = useRef(onCount);
  useEffect(() => {
    countTo.current = onCount;
  });

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch('/api/stripe/invoices');
      const body = (await res.json().catch(() => ({}))) as Invoice[] | { error?: string };
      if (!res.ok) {
        const message = !Array.isArray(body) ? body.error : undefined;
        throw new Error(message || t('invoicesLoadFailed'));
      }
      const list = Array.isArray(body) ? body : [];
      setInvoices(list);
      countTo.current?.(list.length);
    } catch (err) {
      setError(err instanceof Error ? err.message : t('invoicesLoadFailed'));
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => {
    void load();
  }, [load]);

  if (loading) {
    return (
      <div className="space-y-3">
        {Array.from({ length: 3 }).map((_, i) => (
          <Skeleton key={i} className="h-10 w-full" />
        ))}
      </div>
    );
  }

  if (error) {
    return (
      <div className="flex flex-col items-center gap-3 rounded-md border border-destructive/20 bg-destructive/5 p-6 text-center">
        <AlertCircle className="h-5 w-5 text-destructive" />
        <p className="text-sm text-muted-foreground">{error}</p>
        <Button variant="outline" size="sm" onClick={() => void load()}>
          <RotateCw className="me-2 h-4 w-4" />
          {tCommon('retry')}
        </Button>
      </div>
    );
  }

  if (invoices.length === 0) {
    return <p className="text-sm text-muted-foreground">{t('noInvoices')}</p>;
  }

  function formatCurrency(amount: number, currency: string) {
    return new Intl.NumberFormat('en-US', {
      style: 'currency',
      currency: currency.toUpperCase(),
    }).format(amount);
  }

  function statusVariant(status: string | null) {
    switch (status) {
      case 'paid':
        return 'default' as const;
      case 'open':
        return 'secondary' as const;
      case 'uncollectible':
      case 'void':
        return 'destructive' as const;
      default:
        return 'outline' as const;
    }
  }

  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>{t('invoiceNumber')}</TableHead>
          <TableHead>{t('invoiceDate')}</TableHead>
          <TableHead>{t('invoiceAmount')}</TableHead>
          <TableHead>{t('invoiceStatus')}</TableHead>
          <TableHead className="text-end">{t('invoiceDownload')}</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {invoices.map((inv) => (
          <TableRow key={inv.id}>
            <TableCell className="font-medium">{inv.number ?? '—'}</TableCell>
            <TableCell>
              {inv.date
                ? new Date(inv.date).toLocaleDateString(intlLocaleOf(locale), {
                    year: 'numeric',
                    month: 'short',
                    day: 'numeric',
                  })
                : '—'}
            </TableCell>
            <TableCell>{formatCurrency(inv.amount, inv.currency)}</TableCell>
            <TableCell>
              <Badge variant={statusVariant(inv.status)}>{inv.status ?? 'unknown'}</Badge>
            </TableCell>
            <TableCell className="text-end">
              {inv.pdfUrl ? (
                <a
                  data-own-file
                  href={inv.pdfUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label={t('invoiceDownloadOne', { number: inv.number ?? '—' })}
                  className="inline-flex h-7 w-7 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                >
                  <Download className="h-4 w-4" />
                </a>
              ) : (
                '—'
              )}
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}
