'use client';

import { useEffect, useState } from 'react';
import { useFormatter, useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { Loader2 } from 'lucide-react';
import { Link, useRouter } from '@/i18n/navigation';
import { Button } from '@/components/ui/button';
import { buttonVariants } from '@/components/ui/button-variants';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  convertPitchProject,
  getPitchConversion,
  type PitchConversion,
} from '@/lib/actions/pitch-projects';
import { BRANDS_SETTINGS_PATH } from '@/lib/brand-path';
import { useBrandStore } from '@/stores/use-brand-store';
import { cn } from '@/lib/utils';

/**
 * Convert to brand (00677, the owner's mockup E): what converting takes of
 * the plan, now and after, before anything happens. Without a free brand or
 * room for the pitch's prompts, Convert stays off and a red line says why,
 * with the way to Settings › Brands. The pitch keeps its row and everything
 * under it; the server checks the same again.
 */
export function ConvertPitchDialog({
  brand,
  open,
  onOpenChange,
}: {
  brand: { id: string; name: string };
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const t = useTranslations('pitchProjects.convert');
  const format = useFormatter();
  const router = useRouter();
  const updateBrand = useBrandStore((s) => s.updateBrand);
  const [room, setRoom] = useState<PitchConversion | null>(null);
  const [converting, setConverting] = useState(false);

  useEffect(() => {
    if (!open) return;
    let live = true;
    setRoom(null);
    getPitchConversion(brand.id)
      .then((next) => live && setRoom(next))
      .catch(() => live && setRoom(null));
    return () => {
      live = false;
    };
  }, [open, brand.id]);

  const brandsFull = room !== null && room.brands.max !== -1 && room.brands.used >= room.brands.max;
  const promptsFull =
    room !== null &&
    room.locations.max !== -1 &&
    room.locations.used + room.prompts > room.locations.max;
  const count = (used: number, max: number) =>
    max === -1
      ? t('unlimited', { used: format.number(used) })
      : t('count', { used: format.number(used), max: format.number(max) });

  const convert = async () => {
    setConverting(true);
    try {
      const result = await convertPitchProject(brand.id);
      if (!result.ok) {
        toast.error(result.error);
        return;
      }
      updateBrand(brand.id, { pitchExpiresAt: null });
      toast.success(t('done', { brand: brand.name }));
      onOpenChange(false);
      router.refresh();
    } catch {
      toast.error(t('failed'));
    } finally {
      setConverting(false);
    }
  };

  const rows = room
    ? [
        {
          label: t('brands'),
          now: count(room.brands.used, room.brands.max),
          after: count(room.brands.used + 1, room.brands.max),
          over: brandsFull,
        },
        {
          label: t('locations'),
          now: count(room.locations.used, room.locations.max),
          after: count(room.locations.used + room.prompts, room.locations.max),
          over: promptsFull,
        },
      ]
    : [];

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md" data-slot="convert-pitch-dialog">
        <DialogHeader>
          <DialogTitle>{t('title', { brand: brand.name })}</DialogTitle>
          <DialogDescription>{t('body')}</DialogDescription>
        </DialogHeader>

        {room ? (
          <table className="w-full text-sm">
            <thead>
              <tr className="text-xs text-muted-foreground">
                <th className="py-1 text-start font-medium">{t('yourPlan')}</th>
                <th className="py-1 text-end font-medium">{t('now')}</th>
                <th className="py-1 text-end font-medium">{t('after')}</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.label} className="border-t">
                  <td className="py-2">{row.label}</td>
                  <td className="py-2 text-end tabular-nums text-muted-foreground">{row.now}</td>
                  <td
                    className={cn(
                      'py-2 text-end font-medium tabular-nums',
                      row.over && 'text-red-600 dark:text-red-400',
                    )}
                  >
                    {row.after}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <div className="flex justify-center py-4">
            <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />
          </div>
        )}

        {room &&
          (brandsFull || promptsFull ? (
            <div className="space-y-2">
              <p className="text-sm text-red-600 dark:text-red-400" role="alert">
                {brandsFull
                  ? t('brandsFull', { max: room.brands.max })
                  : t('promptsFull', { count: room.prompts })}
              </p>
              <Link
                href={BRANDS_SETTINGS_PATH}
                onClick={() => onOpenChange(false)}
                className={buttonVariants({ variant: 'outline', size: 'sm' })}
              >
                {t('openSettings')}
              </Link>
            </div>
          ) : (
            <p className="text-sm text-muted-foreground">{t('note')}</p>
          ))}

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            {t('cancel')}
          </Button>
          <Button
            onClick={() => void convert()}
            disabled={!room || brandsFull || promptsFull || converting}
            data-action="pitch.convert"
          >
            {converting && <Loader2 className="me-2 h-4 w-4 animate-spin" />}
            {t('confirm')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
