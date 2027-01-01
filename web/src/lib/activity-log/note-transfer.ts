import { downloadsClosed } from '@/lib/download';
import type { ExportFormat, ExportKind } from './transfers';

/** An export or an import the browser made itself. */
export type BrowserTransfer = {
  brandId: string | null | undefined;
  /** Rows in the file; left out for a document. */
  rows?: number;
} & (
  | { direction: 'export'; kind: ExportKind; format: ExportFormat }
  | { direction: 'import'; kind: 'competitors' }
);

/**
 * Tells the activity log about a file the browser built or read (#3891),
 * once it is saved. Never waited for and never throws: the file is the
 * person's either way. A request of its own, not a server action, so the
 * page's next action doesn't queue behind it; keepalive, so it goes out when
 * they leave the page.
 */
export function noteTransfer(transfer: BrowserTransfer): void {
  if (!transfer.brandId || (transfer.direction === 'export' && downloadsClosed())) return;
  try {
    void Promise.resolve(
      fetch('/api/activity/transfers', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(transfer),
        keepalive: true,
      }),
    ).catch(() => {});
  } catch {
    // Logging never gets in the export's way.
  }
}

/** A file saved in the browser: its kind, format and rows, never its name. */
export const noteExport = (
  brandId: string | null | undefined,
  kind: ExportKind,
  format: ExportFormat,
  rows?: number,
): void => noteTransfer({ direction: 'export', brandId, kind, format, rows });
