'use client';

import { useEffect, useRef, useState } from 'react';
import { useTimeZone, useTranslations } from 'next-intl';
import { FileSpreadsheet } from 'lucide-react';
import { HeaderIconAction } from '@/components/layout/header-icon-action';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Link } from '@/i18n/navigation';
import { readSheetStatus, writeGoogleSheet } from '@/lib/integrations-client';
import { sheetTable, type SheetsView } from '@/lib/sheets-table';

export interface ExportTable {
  headers: string[];
  rows: Record<string, unknown>[];
}

/** Each person connects their own Google account there (no workspace-wide sign-in). */
const SHEETS_SETTINGS_HREF = '/dashboard/settings?tab=integrations';

export function GoogleSheetsExport({
  brandId,
  view,
  disabled,
  table,
}: {
  brandId: string;
  view: SheetsView;
  disabled: boolean;
  table: () => ExportTable | Promise<ExportTable>;
}) {
  const t = useTranslations('sheets');
  // The columns' and values' names, by their full path (lib/sheets-table.ts).
  const tAll = useTranslations();
  const timeZone = useTimeZone() ?? 'UTC';
  const [status, setStatus] = useState<{ configured: boolean; accountId: string | null }>();
  const [open, setOpen] = useState(false);
  const [destination, setDestination] = useState('');
  const [url, setUrl] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const sending = useRef(false);
  useEffect(() => {
    let active = true;
    void readSheetStatus(brandId).then((result) => {
      if (active && result.ok) setStatus(result.value);
    });
    return () => {
      active = false;
    };
  }, [brandId]);
  if (!status?.configured) return null;
  const key = ['ansvisor-sheets', brandId, view, status.accountId].join(':');
  function show() {
    setError('');
    setUrl('');
    setDestination('');
    try {
      setDestination(localStorage.getItem(key) ?? '');
    } catch {
      /* Storage is optional. */
    }
    setOpen(true);
  }
  async function send() {
    if (disabled || !status?.accountId || sending.current) return;
    const target = destination.trim();
    const id =
      /^https:\/\/docs\.google\.com\/spreadsheets\/d\/([a-zA-Z0-9_-]{1,200})(?:[/?#].*)?$/.exec(
        target,
      )?.[1];
    if (target && !id) {
      setError(t('invalid'));
      return;
    }
    sending.current = true;
    setBusy(true);
    setError('');
    try {
      const { values, columns } = sheetTable(view, await table(), {
        message: (path, words) =>
          tAll.has(path as never) ? tAll(path as never, words as never) : null,
        timeZone,
      });
      const result = await writeGoogleSheet(brandId, {
        accountId: status.accountId,
        // The new spreadsheet's name, in the person's language.
        title: t(`titles.${view}`),
        values,
        columns,
        spreadsheetId: id,
      });
      if (!result.ok) throw new Error();
      setUrl(result.value);
      try {
        localStorage.setItem(key, result.value);
      } catch {
        /* Export already succeeded. */
      }
    } catch {
      setError(t('failed'));
    } finally {
      sending.current = false;
      setBusy(false);
    }
  }
  return (
    <>
      <HeaderIconAction label={t('export')}>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          aria-label={t('export')}
          className="text-muted-foreground"
          disabled={disabled}
          onClick={show}
        >
          <FileSpreadsheet className="h-4 w-4" />
        </Button>
      </HeaderIconAction>
      <Dialog
        open={open}
        onOpenChange={(value) => {
          if (!busy) setOpen(value);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t('export')}</DialogTitle>
            <DialogDescription>{t('hint')}</DialogDescription>
          </DialogHeader>
          {!status.accountId ? (
            <Link href={SHEETS_SETTINGS_HREF}>{t('connect')}</Link>
          ) : url ? (
            <a href={url} target="_blank" rel="noreferrer">
              {t('open')}
            </a>
          ) : (
            <>
              <label>
                {t('destination')}
                <Input
                  value={destination}
                  onChange={(event) => setDestination(event.target.value)}
                  disabled={busy}
                />
              </label>
              {error && <p role="alert">{error}</p>}
              <Button onClick={send} disabled={busy || disabled}>
                {t(busy ? 'busy' : 'send')}
              </Button>
            </>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}
