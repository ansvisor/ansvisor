'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { Crown, Info, TimerIcon } from 'lucide-react';
import { toast } from 'sonner';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { buttonVariants } from '@/components/ui/button-variants';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Link } from '@/i18n/navigation';
import { saveIdleSignOut, type IdleSignOutSettings } from '@/lib/actions/idle-sign-out';
import { IDLE_TIMEOUT_MINUTES } from '@/lib/idle-sign-out';

const OFF = 'off';
const BILLING = '/dashboard/settings/billing';

/**
 * Settings › Team & access › Sign-in & security › Sign out when idle (00678,
 * #3486; the approved mockup, 2026-12-23): off, or how long people may be
 * inactive before the dashboard signs them out. Admins only; plans without it
 * see the card locked.
 */
export function IdleSignOutCard({
  settings,
  onSaved,
}: {
  settings: IdleSignOutSettings;
  onSaved?: () => void;
}) {
  const t = useTranslations('settings.idleSignOut');
  const stored = settings.minutes === null ? OFF : String(settings.minutes);
  const [value, setValue] = useState(stored);
  const [saving, setSaving] = useState(false);
  const changed = value !== stored;
  const on = stored !== OFF;

  const items = [
    { value: OFF, label: t('off') },
    ...IDLE_TIMEOUT_MINUTES.map((minutes) => ({
      value: String(minutes),
      label: t('duration', { minutes }),
    })),
  ];

  async function save() {
    setSaving(true);
    try {
      const result = await saveIdleSignOut({ minutes: value === OFF ? null : Number(value) });
      if (!result.ok) {
        toast.error(t(`errors.${result.reason}`));
        return;
      }
      toast.success(t('saved'));
      onSaved?.();
    } catch {
      toast.error(t('errors.failed'));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Card data-slot="idle-sign-out">
      <CardHeader className="flex flex-row items-start justify-between gap-3">
        <div className="space-y-1">
          <CardTitle className="flex items-center gap-2">
            <TimerIcon className="h-4 w-4 text-muted-foreground" aria-hidden />
            {t('title')}
          </CardTitle>
          <p className="text-sm text-muted-foreground">{t('description')}</p>
        </div>
        {settings.allowed && (
          <Badge
            variant="outline"
            className={
              on
                ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400'
                : 'border-transparent bg-secondary text-secondary-foreground'
            }
          >
            {on ? t('on') : t('off')}
          </Badge>
        )}
      </CardHeader>
      <CardContent className="space-y-5">
        {!settings.allowed ? (
          <div className="flex flex-wrap items-start gap-3 rounded-lg border border-amber-200 bg-amber-50 p-3 dark:border-amber-900/50 dark:bg-amber-950/30">
            <Crown
              className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-500"
              aria-hidden
            />
            <div className="min-w-0 flex-1 text-sm">
              <p className="font-medium text-amber-900 dark:text-amber-200">{t('planOnly')}</p>
              <p className="text-amber-800/80 dark:text-amber-300/80">{t('planOnlyHint')}</p>
            </div>
            <Link href={BILLING} className={buttonVariants({ variant: 'outline' })}>
              {t('comparePlans')}
            </Link>
          </div>
        ) : (
          <>
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div className="min-w-0 flex-1 basis-72">
                <p id="idle-sign-out-label" className="text-sm font-medium">
                  {t('label')}
                </p>
                <p className="mt-0.5 text-sm text-muted-foreground">{t('hint')}</p>
              </div>
              <Select
                items={items}
                value={value}
                onValueChange={(next) => setValue((next as string | null) ?? OFF)}
                disabled={saving}
              >
                <SelectTrigger aria-labelledby="idle-sign-out-label" className="h-8 w-44">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {items.map((item) => (
                    <SelectItem key={item.value} value={item.value}>
                      {item.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <p className="flex items-start gap-1.5 text-xs text-muted-foreground">
              <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />
              <span>{t('note')}</span>
            </p>
            {changed && (
              <div className="flex flex-wrap items-center justify-end gap-2">
                <span className="me-auto text-xs text-muted-foreground">{t('applies')}</span>
                <Button
                  type="button"
                  variant="outline"
                  disabled={saving}
                  onClick={() => setValue(stored)}
                >
                  {t('cancel')}
                </Button>
                <Button type="button" disabled={saving} onClick={() => void save()}>
                  {saving ? t('saving') : t('save')}
                </Button>
              </div>
            )}
          </>
        )}
      </CardContent>
    </Card>
  );
}
