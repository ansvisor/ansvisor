'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { FilterSelect } from '@/components/brand-visibility/filter-select';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { KPI_KEYS } from '@/lib/insights-kpi-pins';
import {
  DASHBOARD_RANGES,
  MAX_NOTE_TEXT,
  MAX_WIDGET_TITLE,
  widgetSchema,
  type DashboardRange,
  type DashboardWidget,
} from '@/lib/dashboards/schema';

const SCOPES = ['all', 'own', 'competitors', 'third_party'] as const;

/**
 * One widget's settings (#3643): its title, a date range of its own or the
 * dashboard's, and what its type lets you pick. Applies to the draft only;
 * the dashboard is saved with Save.
 */
export function WidgetSettingsDialog({
  widget,
  onClose,
  onApply,
}: {
  widget: DashboardWidget | null;
  onClose: () => void;
  onApply: (next: DashboardWidget) => void;
}) {
  return (
    <Dialog open={widget !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-md">
        {widget && (
          <SettingsForm key={widget.id} widget={widget} onClose={onClose} onApply={onApply} />
        )}
      </DialogContent>
    </Dialog>
  );
}

function SettingsForm({
  widget,
  onClose,
  onApply,
}: {
  widget: DashboardWidget;
  onClose: () => void;
  onApply: (next: DashboardWidget) => void;
}) {
  const t = useTranslations('dashboards');
  const tc = useTranslations('common');
  const tk = useTranslations('insights.kpi');
  const [title, setTitle] = useState(widget.settings.title ?? '');
  const [range, setRange] = useState<string>(
    widget.type === 'note' ? '' : (widget.settings.filters?.range ?? ''),
  );
  const [metric, setMetric] = useState<string>(
    widget.type === 'kpi' ? widget.settings.metric : 'visibility',
  );
  const [scope, setScope] = useState<string>(
    widget.type === 'cited-domains' ? (widget.settings.scope ?? 'all') : 'all',
  );
  const [rows, setRows] = useState<string>(
    widget.type === 'cited-domains' ? String(widget.settings.rows ?? 10) : '10',
  );
  const [text, setText] = useState(widget.type === 'note' ? widget.settings.text : '');

  const build = (): DashboardWidget | null => {
    const own = title.trim() ? { title: title.trim() } : {};
    // A widget's own filters are its range only (v1); the rest follow the bar.
    const filters = range ? { filters: { range: range as DashboardRange } } : {};
    const kept = { ...widget };
    let settings: Record<string, unknown>;
    switch (widget.type) {
      case 'note':
        settings = { ...own, text: text.trim() };
        break;
      case 'kpi':
        settings = { ...own, ...filters, metric };
        break;
      case 'cited-domains':
        settings = { ...own, ...filters, scope, rows: Number(rows) };
        break;
      case 'visibility-trend':
        settings = {
          ...own,
          ...filters,
          ...(widget.settings.competitorIds
            ? { competitorIds: widget.settings.competitorIds }
            : {}),
        };
        break;
      default:
        settings = { ...own, ...filters };
    }
    const parsed = widgetSchema.safeParse({ ...kept, settings });
    return parsed.success ? parsed.data : null;
  };
  const next = build();

  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        if (!next) return;
        onApply(next);
        onClose();
      }}
    >
      <DialogHeader>
        <DialogTitle>{t('settings.title', { widget: t(`widgets.${widget.type}`) })}</DialogTitle>
        <DialogDescription>{t('settings.description')}</DialogDescription>
      </DialogHeader>

      <div className="space-y-1.5">
        <Label htmlFor="widget-title">{t('settings.widgetTitle')}</Label>
        <Input
          id="widget-title"
          value={title}
          maxLength={MAX_WIDGET_TITLE}
          placeholder={t(`widgets.${widget.type}`)}
          onChange={(e) => setTitle(e.target.value)}
        />
      </div>

      {widget.type === 'note' ? (
        <div className="space-y-1.5">
          <Label htmlFor="widget-text">{t('settings.text')}</Label>
          <Textarea
            id="widget-text"
            value={text}
            maxLength={MAX_NOTE_TEXT}
            rows={5}
            onChange={(e) => setText(e.target.value)}
          />
          <p className="text-end text-xs text-muted-foreground">
            {text.length}/{MAX_NOTE_TEXT}
          </p>
        </div>
      ) : (
        <div className="flex flex-wrap gap-2" data-guide="widget-dates">
          <FilterSelect
            label={t('settings.range')}
            value={range}
            allLabel={t('settings.followDashboard')}
            options={DASHBOARD_RANGES.map((r) => ({ value: r, label: t(`ranges.${r}`) }))}
            onChange={setRange}
          />
          {widget.type === 'kpi' && (
            <FilterSelect
              label={t('settings.metric')}
              value={metric}
              options={KPI_KEYS.map((k) => ({ value: k, label: tk(k) }))}
              onChange={(v) => v && setMetric(v)}
            />
          )}
          {widget.type === 'cited-domains' && (
            <>
              <FilterSelect
                label={t('settings.scope')}
                value={scope}
                options={SCOPES.map((s) => ({ value: s, label: t(`scopes.${s}`) }))}
                onChange={(v) => v && setScope(v)}
              />
              <FilterSelect
                label={t('settings.rows')}
                value={rows}
                options={['5', '10'].map((n) => ({ value: n, label: n }))}
                onChange={(v) => v && setRows(v)}
              />
            </>
          )}
        </div>
      )}

      <DialogFooter>
        <Button type="button" variant="outline" onClick={onClose}>
          {tc('cancel')}
        </Button>
        <Button type="submit" disabled={!next}>
          {t('settings.apply')}
        </Button>
      </DialogFooter>
    </form>
  );
}
