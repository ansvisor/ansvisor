'use client';

import { useTranslations } from 'next-intl';
import {
  ChartColumn,
  FileText,
  Link as LinkIcon,
  Loader2,
  Presentation,
  Swords,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  REPORT_TEMPLATE_CARDS,
  REPORT_TEMPLATES,
  type ReportTemplateId,
} from '@/lib/reports/templates';

const ICONS: Record<ReportTemplateId, typeof FileText> = {
  weekly_visibility: ChartColumn,
  executive_summary: FileText,
  competitor_benchmark: Swords,
  citation_sources: LinkIcon,
  board_report: Presentation,
};

/**
 * The templates as cards above the list (the owner's mockup, 2026-11-30):
 * each with its icon, name and period, and Generate, which makes one over
 * its default period with its default sections. Four to a row where there
 * is room for them, two where there is less, one under another on a narrow
 * screen. `generating` is the card whose report is being made: every card
 * waits meanwhile.
 */
export function TemplateCards({
  onGenerate,
  generating,
  disabled,
}: {
  onGenerate: (id: ReportTemplateId) => void;
  generating: ReportTemplateId | null;
  disabled: boolean;
}) {
  const t = useTranslations('reports');
  const cards = REPORT_TEMPLATE_CARDS.flatMap((id) =>
    REPORT_TEMPLATES.filter((tpl) => tpl.id === id),
  );
  return (
    <div className="@container" role="group" aria-label={t('templateLabel')}>
      <div className="grid gap-3 @2xl:grid-cols-2 @6xl:grid-cols-4">
        {cards.map((tpl) => {
          const Icon = ICONS[tpl.id];
          const name = t(`templates.${tpl.id}.name`);
          return (
            <div
              key={tpl.id}
              data-slot="report-template-card"
              data-template={tpl.id}
              className="flex items-center gap-3 rounded-xl border bg-card px-4 py-3.5 transition-colors hover:border-foreground/25"
            >
              <span className="flex h-[34px] w-[34px] flex-none items-center justify-center rounded-lg bg-muted">
                <Icon aria-hidden className="h-4 w-4 text-muted-foreground" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-medium">{name}</span>
                <span className="block text-xs text-muted-foreground">
                  {t(`presets.${tpl.defaultPreset}`)}
                </span>
              </span>
              <Button
                type="button"
                variant="outline"
                size="sm"
                data-action="reports.generateTemplate"
                aria-label={t('cards.generateLabel', { name })}
                disabled={disabled || generating !== null}
                onClick={() => onGenerate(tpl.id)}
                className="shrink-0 gap-1.5"
              >
                {generating === tpl.id && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                {t('cards.generate')}
              </Button>
            </div>
          );
        })}
      </div>
    </div>
  );
}
