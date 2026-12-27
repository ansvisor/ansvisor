'use client';

import { useCallback, useEffect, useState } from 'react';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { Loader2 } from 'lucide-react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Skeleton } from '@/components/ui/skeleton';
import { useUpgradeGate } from '@/components/providers/upgrade-gate';
import { getVisibilityAlerts, saveVisibilityAlert } from '@/lib/actions/visibility-alerts';
import { formatDate, formatNumber } from '@/lib/format';
import {
  THRESHOLD_MAX,
  THRESHOLD_MIN,
  alertStatus,
  parseThreshold,
  type VisibilityAlert,
} from '@/lib/visibility-alerts';

/**
 * Settings › Notifications, "Visibility score alerts" (00607), for Admins and
 * Managers: each brand's alert line, a Visibility score out of 100. Once a
 * day the server checks the brand's score over the last seven days and, when
 * it has fallen below the line, e-mails the brand's people once; it's armed
 * again when the score is back. Each person can turn the e-mail off in
 * "Your e-mails" (Visibility score alert).
 */
export function VisibilityAlertsCard() {
  const t = useTranslations('settings.visibilityAlerts');
  const tActions = useTranslations('readOnly.actions');
  const { guard } = useUpgradeGate();
  const [alerts, setAlerts] = useState<VisibilityAlert[] | null>(null);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [invalid, setInvalid] = useState<Record<string, boolean>>({});
  const [failed, setFailed] = useState(false);
  const [savingBrand, setSavingBrand] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const state = await getVisibilityAlerts();
      setAlerts(state.alerts);
      setDrafts(
        Object.fromEntries(
          state.alerts.map((alert) => [alert.brandId, alert.threshold?.toString() ?? '']),
        ),
      );
    } catch {
      setFailed(true);
      toast.error(t('loadFailed'));
    }
  }, [t]);

  useEffect(() => {
    void load();
  }, [load]);

  async function save(alert: VisibilityAlert, raw: string) {
    if (savingBrand) return;
    const threshold = parseThreshold(raw);
    if (threshold === undefined) {
      setInvalid((prev) => ({ ...prev, [alert.brandId]: true }));
      return;
    }
    setSavingBrand(alert.brandId);
    try {
      const next = await saveVisibilityAlert({ brandId: alert.brandId, threshold });
      setAlerts((prev) =>
        prev ? prev.map((row) => (row.brandId === next.brandId ? next : row)) : prev,
      );
      setDrafts((prev) => ({ ...prev, [alert.brandId]: next.threshold?.toString() ?? '' }));
      toast.success(
        next.threshold === null
          ? t('removed', { brand: alert.brandName })
          : t('saved', { brand: alert.brandName }),
      );
    } catch {
      toast.error(t('saveFailed'));
    } finally {
      setSavingBrand(null);
    }
  }

  function statusLine(alert: VisibilityAlert) {
    const values = {
      threshold: alert.threshold ?? 0,
      score: alert.lastScore === null ? '' : formatNumber(alert.lastScore),
      checked: formatDate(alert.checkedAt),
      sent: formatDate(alert.alertedAt),
    };
    return t(`status.${alertStatus(alert)}`, values);
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex flex-wrap items-center gap-2">
          {t('title')}
          <Badge variant="outline" className="text-muted-foreground">
            {t('editors')}
          </Badge>
        </CardTitle>
        <CardDescription>{t('description')}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        {!alerts ? (
          failed ? (
            <p className="text-sm text-muted-foreground">{t('loadFailed')}</p>
          ) : (
            <Skeleton className="h-24 w-full" />
          )
        ) : alerts.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t('noBrands')}</p>
        ) : (
          alerts.map((alert) => {
            const id = `visibility-alert-${alert.brandId}`;
            const draft = drafts[alert.brandId] ?? '';
            const isBelow = alertStatus(alert) === 'alerted' || alertStatus(alert) === 'below';
            return (
              <div
                key={alert.brandId}
                data-brand={alert.brandId}
                className="space-y-2 rounded-lg border p-3"
              >
                <div className="flex flex-wrap items-end justify-between gap-3">
                  <p className="min-w-0 text-sm font-medium [overflow-wrap:anywhere]">
                    {alert.brandName}
                  </p>
                  <div className="flex flex-wrap items-end gap-2">
                    <div className="space-y-1">
                      <Label htmlFor={id} className="text-xs text-muted-foreground">
                        {t('line')}
                      </Label>
                      <div className="flex items-center gap-1.5">
                        <Input
                          id={id}
                          type="number"
                          inputMode="numeric"
                          min={THRESHOLD_MIN}
                          max={THRESHOLD_MAX}
                          step={1}
                          className="h-8 w-20"
                          value={draft}
                          placeholder={t('placeholder')}
                          aria-invalid={invalid[alert.brandId] ? true : undefined}
                          onChange={(e) => {
                            setDrafts((prev) => ({ ...prev, [alert.brandId]: e.target.value }));
                            setInvalid((prev) => ({ ...prev, [alert.brandId]: false }));
                          }}
                        />
                        <span className="text-sm text-muted-foreground">{t('outOf')}</span>
                      </div>
                    </div>
                    <Button
                      size="sm"
                      data-guide="save-score-alert"
                      onClick={guard(() => void save(alert, draft), {
                        action: tActions('saveNotifications'),
                      })}
                      disabled={savingBrand !== null}
                      className="gap-2"
                    >
                      {savingBrand === alert.brandId && (
                        <Loader2 className="h-4 w-4 animate-spin" />
                      )}
                      {t('save')}
                    </Button>
                    {alert.threshold !== null && (
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={guard(() => void save(alert, ''), {
                          action: tActions('saveNotifications'),
                        })}
                        disabled={savingBrand !== null}
                      >
                        {t('remove')}
                      </Button>
                    )}
                  </div>
                </div>
                {invalid[alert.brandId] ? (
                  <p className="text-xs text-destructive">{t('invalid')}</p>
                ) : (
                  <p
                    className={
                      isBelow
                        ? 'text-xs text-amber-700 dark:text-amber-400'
                        : 'text-xs text-muted-foreground'
                    }
                  >
                    {statusLine(alert)}
                  </p>
                )}
              </div>
            );
          })
        )}
      </CardContent>
    </Card>
  );
}
