'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { Clock, Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Label } from '@/components/ui/label';
import { TimeZonePicker } from '@/components/settings/time-zone-picker';
import { usePlanContext } from '@/components/providers/plan-provider';
import { useUpgradeGate } from '@/components/providers/upgrade-gate';
import { useCaughtErrorText } from '@/hooks/use-server-error';
import { useUserRole } from '@/hooks/use-user-role';
import { updateBrand } from '@/lib/actions/brand';
import type { Brand } from '@/types';

/**
 * Brand settings › General › Daily tracking time (00627): the time zone the
 * brand's daily run follows, at about 03:00 there, so its answers are fresh
 * by morning. A new brand takes its creator's zone; "Not set" keeps it with
 * the 02:00 UTC batch. Admins and managers change it, as every brand
 * setting; saved as it changes. Cloud only: a self-hosted install runs every
 * brand in its one daily cron.
 */
export function TrackingTimeCard({
  brand,
  onUpdate,
}: {
  brand: Brand;
  onUpdate: (updates: Partial<Brand>) => void;
}) {
  const { isCloud } = usePlanContext();
  const t = useTranslations('brands.settings.trackingTime');
  const tActions = useTranslations('readOnly.actions');
  const caughtError = useCaughtErrorText();
  const { canManage } = useUserRole();
  // A read-only workspace (plan not active): the picker opens the upgrade dialog instead.
  const { guard } = useUpgradeGate();
  const [zone, setZone] = useState<string | null>(brand.trackingTimeZone ?? null);
  const [now] = useState(() => new Date());
  const [saving, setSaving] = useState(false);

  if (!isCloud) return null;

  async function pick(next: string | null) {
    if (!canManage) return;
    const before = zone;
    setZone(next);
    setSaving(true);
    try {
      await updateBrand(brand.id, { trackingTimeZone: next });
      onUpdate({ trackingTimeZone: next });
      toast.success(t('saved'));
    } catch (err) {
      setZone(before);
      toast.error(caughtError(err, t('saveFailed')));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Card data-slot="brand-tracking-time">
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Clock className="h-4 w-4" />
          {t('title')}
        </CardTitle>
        <CardDescription>{t('description', { brand: brand.name })}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-2">
        <div className="flex items-center gap-2">
          <Label htmlFor="brand-tracking-time-zone">{t('label')}</Label>
          {saving && <Loader2 className="h-3.5 w-3.5 animate-spin text-muted-foreground" />}
        </div>
        <div className="max-w-md">
          <TimeZonePicker
            id="brand-tracking-time-zone"
            value={zone}
            onChange={guard((next: string | null) => void pick(next), {
              action: tActions('changeTrackingTime'),
            })}
            automaticLabel={t('notSet')}
            searchPlaceholder={t('search')}
            emptyText={t('empty')}
            disabled={saving || !canManage}
            now={now}
            action="brands.settings.trackingTime"
          />
        </div>
        <p className="text-xs text-muted-foreground">{t('hint')}</p>
        {!canManage && <p className="text-xs text-muted-foreground">{t('managersOnly')}</p>}
      </CardContent>
    </Card>
  );
}
