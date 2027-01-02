'use client';

import { createContext, useContext, useRef, useState, type ReactNode, type RefObject } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { Download, Loader2, type LucideIcon } from 'lucide-react';
import { toast } from 'sonner';
import { ChartDownload } from '@/components/chart-download';
import { useEarlyAccess } from '@/components/early-access/context';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { chartFileName, downloadChart } from '@/lib/chart-export';
import { saveBlob } from '@/lib/download';
import { numberFormat } from '@/lib/number-format';
import { cn } from '@/lib/utils';
import { useBrandStore } from '@/stores/use-brand-store';

interface Scope {
  range: string;
  /** The last filters' figures are still on screen while the new ones are read. */
  stale: boolean;
  /**
   * The brand the figures are of, where it may not be the one picked (a
   * chat's); undefined for the one picked, null for several (Portfolio).
   */
  brandId?: string | null;
  /** The cards' icon, where a CSV download stands near each; else a download one. */
  icon?: LucideIcon;
}

/**
 * What a page's cards show, for their pictures. Only cards inside one offer a
 * picture: a public link (a shared dashboard) has no brand, no white label
 * and no member to sign it for.
 */
const CardImageContext = createContext<Scope | null>(null);

export function CardImageScope({
  range,
  stale,
  brandId,
  icon,
  children,
}: {
  /**
   * The cards' date range in words ("Last 30 days"); the scope around this
   * one's when left out. Null: no pictures in here (an answer still being written).
   */
  range?: string | null;
  /** No picture meanwhile: it would put the new range over the old figures. */
  stale?: boolean;
  /**
   * Another brand than the one picked: its name and its white label are on
   * the picture. Null for several brands: no brand's name, the workspace's kit.
   */
  brandId?: string | null;
  /** Another icon for the cards in here, where each has a CSV download near it (a dashboard). */
  icon?: LucideIcon;
  children: ReactNode;
}) {
  const outer = useContext(CardImageContext);
  const scope = {
    range: range === undefined ? outer?.range : range,
    stale: stale ?? outer?.stale ?? false,
    brandId: brandId === undefined ? outer?.brandId : brandId,
    icon: icon ?? outer?.icon,
  };
  const value = typeof scope.range === 'string' ? (scope as Scope) : null;
  return <CardImageContext.Provider value={value}>{children}</CardImageContext.Provider>;
}

/** Whether this browser can put a picture on the clipboard. */
function canCopyImages(): boolean {
  if (typeof ClipboardItem === 'undefined' || !navigator.clipboard?.write) return false;
  return typeof ClipboardItem.supports !== 'function' || ClipboardItem.supports('image/png');
}

/**
 * Save the card this sits on as a picture (#3892): Download PNG and Copy
 * image, and the chart's own SVG on a chart card. `card` names the file,
 * `<card>-<brand>-<date>`. Put it last in the card's header; buttons, tabs
 * and filters stay out of the picture by themselves, and anything else with
 * `data-card-image="skip"` (lib/card-image.ts).
 */
export function CardImage({
  card,
  title,
  range: ownRange,
  chartRef,
  stale = false,
  icon,
  className,
}: {
  /** The card's name in the file name, e.g. "you-vs-rivals". */
  card: string;
  /** The picture's title, for a card without a `CardTitle`; a function is asked at the click. */
  title?: string | (() => string);
  /** The dates of a card that has its own, in place of the page's; '' when the card says them. */
  range?: string;
  /** The element a chart card's chart is drawn in: adds "SVG image". */
  chartRef?: RefObject<HTMLElement | null>;
  /** This card alone still shows the last range's figures. */
  stale?: boolean;
  /** Another icon, where the header has a Download of its own (a CSV) beside this. */
  icon?: LucideIcon;
  className?: string;
}) {
  const t = useTranslations('cardImage');
  const locale = useLocale();
  const f = numberFormat(locale);
  const scope = useContext(CardImageContext);
  const early = useEarlyAccess();
  const brandId = scope?.brandId;
  const brand = useBrandStore((s) =>
    // The kit is the workspace's: with several brands, any of them reads it.
    brandId == null ? s.getActiveBrand() : s.brands.find((b) => b.id === brandId),
  );
  const brandName = brandId === null ? undefined : brand?.name;
  const trigger = useRef<HTMLButtonElement>(null);
  const [busy, setBusy] = useState(false);

  if (scope === null) {
    return chartRef ? (
      <ChartDownload chart={card} targetRef={chartRef} className={className} />
    ) : null;
  }

  const Icon = icon ?? scope.icon ?? Download;
  const fileName = (format: 'png' | 'svg') => chartFileName(card, brandName, new Date(), format);

  const draw = async (): Promise<Blob> => {
    // Read on the first click: a page's cards don't carry it.
    const [{ CARD_SELECTOR, cardToPng }, { pictureBranding }] = await Promise.all([
      import('@/lib/card-image'),
      import('@/lib/white-label/export-name'),
    ]);
    const element = trigger.current?.closest<HTMLElement>(CARD_SELECTOR);
    if (!element) throw new Error('No card');
    const { footer, logo } = brand
      ? await pictureBranding(brand.id)
      : { footer: false, logo: null };
    const today = new Date().toLocaleDateString(locale, { dateStyle: 'medium' });
    return cardToPng(element, {
      title: typeof title === 'function' ? title() : title,
      meta: [brandName, ownRange ?? scope.range, today].filter(Boolean).join(' · '),
      footer,
      logo,
      rows: (start, end, total) => {
        const count = Number(total);
        return t('rows', {
          start: f.number(start),
          end: f.number(end),
          total: Number.isNaN(count) ? String(total) : f.number(count),
        });
      },
    });
  };

  const run = async (work: () => Promise<void>) => {
    // An example's card isn't the brand's to share (early access).
    if (early) return early();
    if (busy) return;
    setBusy(true);
    try {
      await work();
    } catch (err) {
      console.error('Could not save the card as a picture:', err);
      toast.error(t('failed'));
    } finally {
      setBusy(false);
    }
  };

  const download = () => run(async () => saveBlob(await draw(), fileName('png')));

  const copy = () =>
    run(async () => {
      // The clipboard is asked at the click, with the picture still being
      // drawn: Safari refuses it later.
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': draw() })]);
      toast.success(t('copied'));
    });

  const saveSvg = () =>
    run(async () => {
      if (!chartRef?.current) throw new Error('No chart');
      await downloadChart(chartRef.current, 'svg', fileName('svg'));
    });

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        disabled={scope.stale || stale}
        render={
          <Button
            ref={trigger}
            type="button"
            variant="ghost"
            size="icon-xs"
            data-action="card.saveImage"
            aria-label={t('label')}
            aria-busy={busy || undefined}
            title={t('label')}
            className={cn('shrink-0 text-muted-foreground hover:text-foreground', className)}
          />
        }
      >
        {busy ? <Loader2 className="animate-spin" aria-hidden /> : <Icon aria-hidden />}
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-auto">
        <DropdownMenuItem onClick={() => void download()}>{t('png')}</DropdownMenuItem>
        {canCopyImages() && (
          <DropdownMenuItem onClick={() => void copy()}>{t('copy')}</DropdownMenuItem>
        )}
        {chartRef && <DropdownMenuItem onClick={() => void saveSvg()}>{t('svg')}</DropdownMenuItem>}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/**
 * A row of figures saved as one picture: a quiet heading with the icon, then
 * the cards, which have none of their own. `title` heads the picture where
 * "Key figures" alone wouldn't say whose they are. Outside a page's scope,
 * only the cards.
 */
export function CardImageRow({
  card,
  title,
  range,
  stale,
  className,
  hint,
  children,
}: {
  card: string;
  title?: string;
  range?: string;
  stale?: boolean;
  /** The space between what is inside. */
  className?: string;
  /** A few words beside the title, on screen only. */
  hint?: string;
  children: ReactNode;
}) {
  const t = useTranslations('cardImage');
  const scope = useContext(CardImageContext);
  if (scope === null) return <div className={className}>{children}</div>;
  return (
    <div data-card="box" className="space-y-1.5">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-xs font-medium text-muted-foreground" data-card-image="skip">
          {t('figures')}
          {hint && <span className="font-normal"> · {hint}</span>}
        </h2>
        <CardImage card={card} title={title ?? t('figures')} range={range} stale={stale} />
      </div>
      <div className={className}>{children}</div>
    </div>
  );
}
