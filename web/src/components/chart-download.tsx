'use client';

import type { RefObject } from 'react';
import { useTranslations } from 'next-intl';
import { Download } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { useBrandStore } from '@/stores/use-brand-store';
import { chartFileName, downloadChart, type ChartImageFormat } from '@/lib/chart-export';
import { cn } from '@/lib/utils';

const FORMATS: ChartImageFormat[] = ['png', 'svg'];

/**
 * Download a chart card's chart as a PNG or SVG picture (#3466), named
 * `<chart>-<brand>-<date>`. `targetRef` is the element the chart is drawn
 * in; the picture keeps the colours of the theme on screen.
 */
export function ChartDownload({
  chart,
  targetRef,
  className,
}: {
  /** The chart's name in the file name, e.g. "visibility-trend". */
  chart: string;
  targetRef: RefObject<HTMLElement | null>;
  className?: string;
}) {
  const t = useTranslations('chartDownload');
  const brandName = useBrandStore((s) => s.getActiveBrand()?.name ?? null);

  const save = async (format: ChartImageFormat) => {
    const root = targetRef.current;
    try {
      if (!root) throw new Error('No chart');
      await downloadChart(root, format, chartFileName(chart, brandName, new Date(), format));
    } catch {
      toast.error(t('failed'));
    }
  };

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            aria-label={t('label')}
            title={t('label')}
            className={cn('text-muted-foreground hover:text-foreground', className)}
          />
        }
      >
        <Download aria-hidden />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-auto">
        {FORMATS.map((format) => (
          <DropdownMenuItem key={format} onClick={() => void save(format)}>
            {t(format)}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
