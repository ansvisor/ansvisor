'use client';

import { useEffect, useState } from 'react';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { useRouter } from '@/i18n/navigation';
import { readCatalogReads, type CatalogReadRow } from '@/lib/actions/catalog';
import {
  CATALOG_READS_EVENT,
  catalogReadState,
  catalogReadWaits,
  stopWaitingForCatalogReads,
  type CatalogReadWait,
} from '@/lib/catalog-reads';

/** How often the reads this browser waits for are read again. */
export const CATALOG_READ_POLL_MS = 5000;
/** Where the catalog is: Settings › Integrations › Product catalog. */
export const CATALOG_HREF = '/dashboard/settings/integrations?integration=product-catalog';
const SUGGESTIONS_HREF = '/dashboard/prompts/suggestions';
/** A finished import's message stays this long: the person may be busy elsewhere. */
const TOAST_MS = 20_000;

/**
 * "Product catalog import finished", on whatever dashboard page someone is
 * on when a catalog read they started finishes (00656), at the top right
 * with the app's other messages. It reads only while this browser waits for
 * a read (lib/catalog-reads, kept when a feed is added): otherwise it reads
 * nothing. A read that failed says so, with the way to the catalog.
 */
export function CatalogReadFinished() {
  const t = useTranslations('catalogRead');
  const router = useRouter();
  const [waits, setWaits] = useState<CatalogReadWait[]>([]);

  useEffect(() => {
    const read = () => setWaits(catalogReadWaits());
    read();
    window.addEventListener(CATALOG_READS_EVENT, read);
    window.addEventListener('storage', read);
    return () => {
      window.removeEventListener(CATALOG_READS_EVENT, read);
      window.removeEventListener('storage', read);
    };
  }, []);

  const ids = waits.map((w) => w.sourceId).join(',');
  useEffect(() => {
    if (!ids) return;
    let cancelled = false;
    const say = (row: CatalogReadRow) => {
      if (row.lastStatus === 'ok') {
        toast.success(t('finishedTitle'), {
          description:
            row.categories === null
              ? t('finishedProducts', { products: row.products })
              : t('finishedBody', { products: row.products, categories: row.categories }),
          duration: TOAST_MS,
          action: {
            label: t('writeSuggestions'),
            onClick: () => router.push(SUGGESTIONS_HREF),
          },
          cancel: { label: t('openCatalog'), onClick: () => router.push(CATALOG_HREF) },
        });
      } else {
        toast.error(t('failedTitle'), {
          description: row.lastError ?? t('failedBody'),
          duration: TOAST_MS,
          action: { label: t('openCatalog'), onClick: () => router.push(CATALOG_HREF) },
        });
      }
    };
    const check = async () => {
      const current = catalogReadWaits();
      if (!current.length) return;
      let rows: CatalogReadRow[];
      try {
        rows = await readCatalogReads(current.map((w) => w.sourceId));
      } catch {
        // Tried again on the next tick.
        return;
      }
      if (cancelled) return;
      const settled: string[] = [];
      // Another tab may have said it while this one read: only a wait still kept is said.
      const kept = new Set(catalogReadWaits().map((w) => w.sourceId));
      for (const wait of current) {
        if (!kept.has(wait.sourceId)) continue;
        const row = rows.find((r) => r.id === wait.sourceId) ?? null;
        const state = catalogReadState(wait, row);
        if (state === 'reading') continue;
        settled.push(wait.sourceId);
        if (state === 'done' && row) say(row);
      }
      if (settled.length) stopWaitingForCatalogReads(settled);
    };
    void check();
    const timer = window.setInterval(() => void check(), CATALOG_READ_POLL_MS);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [ids, router, t]);

  return null;
}
