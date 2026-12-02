'use client';

import { useCallback, useEffect, useState } from 'react';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Skeleton } from '@/components/ui/skeleton';
import { useCaughtErrorText } from '@/hooks/use-server-error';
import { useUserRole } from '@/hooks/use-user-role';
import { updateBrand } from '@/lib/actions/brand';
import { usePlanContext } from '@/components/providers/plan-provider';
import { useUpgradeGate } from '@/components/providers/upgrade-gate';
import { LogoField } from '@/components/settings/logo-field';
import { PLANS } from '@/config/plans';
import {
  getBrandClientLogo,
  prepareBrandClientLogoUpload,
  setBrandClientLogo,
  type ClientLogoView,
  type WhiteLabelFailure,
} from '@/lib/actions/white-label';
import { whiteLabelOffered } from '@/lib/white-label/kit';
import { uploadLogo, type LogoUploadError } from '@/lib/white-label/logo-upload';
import type { Brand } from '@/types';

const FAILED = { ok: false, failure: 'failed' } as const;

/**
 * Brand settings › General › Brand logo (00429, 2026-12-02): one logo for the
 * brand. The upload is for the report cover, beside "Prepared for {brand}":
 * Admins and Managers change it, on a plan with white label; elsewhere the
 * plan that has it is named, and a self-host without white label has no
 * upload. Under it, "or paste a logo URL" is the brand's logo URL, the one
 * the app shows (the domain's favicon when it is empty).
 */
export function ClientLogoCard({
  brand,
  onUpdate,
}: {
  brand: Brand;
  onUpdate: (updates: Partial<Brand>) => void;
}) {
  const { isCloud } = usePlanContext();
  const t = useTranslations('brands.settings.clientLogo');
  return (
    <Card>
      <CardHeader>
        <CardTitle>{t('title')}</CardTitle>
        <CardDescription>{t('description', { brand: brand.name })}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {whiteLabelOffered({ isCloud }) && <ClientLogo brand={brand} />}
        <LogoUrlField brand={brand} onUpdate={onUpdate} />
      </CardContent>
    </Card>
  );
}

const LOGO_URL = /^https?:\/\/.+/;

/** The brand's logo URL: saved on its own, into the same column General used. */
function LogoUrlField({
  brand,
  onUpdate,
}: {
  brand: Brand;
  onUpdate: (updates: Partial<Brand>) => void;
}) {
  const t = useTranslations('brands.settings.clientLogo');
  const tBrands = useTranslations('brands');
  const tActions = useTranslations('readOnly.actions');
  const tErrors = useTranslations('brands.settings.errors');
  const caughtError = useCaughtErrorText();
  const { canManage } = useUserRole();
  const { guard } = useUpgradeGate();
  const [value, setValue] = useState(brand.logoUrl ?? '');
  const [saving, setSaving] = useState(false);
  const trimmed = value.trim();
  const invalid = trimmed !== '' && !LOGO_URL.test(trimmed);
  const unchanged = trimmed === (brand.logoUrl ?? '');

  async function save() {
    if (invalid) return;
    setSaving(true);
    try {
      const updated = await updateBrand(brand.id, { logoUrl: trimmed || null });
      onUpdate({ logoUrl: updated.logoUrl, updatedAt: updated.updatedAt });
      setValue(updated.logoUrl ?? '');
      toast.success(t('urlSaved'));
    } catch (err) {
      toast.error(caughtError(err, tErrors('save')));
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-2">
      <Label htmlFor="logo-url">{t('urlLabel')}</Label>
      <div className="flex gap-2">
        <Input
          id="logo-url"
          type="text"
          value={value}
          disabled={!canManage}
          onChange={(e) => setValue(e.target.value)}
          placeholder="https://example.com/logo.png"
        />
        <Button
          variant="outline"
          className="shrink-0"
          disabled={!canManage || saving || invalid || unchanged}
          onClick={guard(() => void save(), { action: tActions('saveBrandSettings') })}
        >
          {t('urlSave')}
        </Button>
      </div>
      {invalid && <p className="text-xs text-destructive">{t('urlInvalid')}</p>}
      <p className="text-xs text-muted-foreground">{tBrands('logoUrlHint')}</p>
    </div>
  );
}

function ClientLogo({ brand }: { brand: Brand }) {
  const t = useTranslations('brands.settings.clientLogo');
  const tKit = useTranslations('settings.whiteLabel');
  const tActions = useTranslations('readOnly.actions');
  const { openUpgrade } = useUpgradeGate();
  const [view, setView] = useState<ClientLogoView | null>(null);
  const [failed, setFailed] = useState(false);

  const show = useCallback((read: Awaited<ReturnType<typeof getBrandClientLogo>>) => {
    if (!read.ok) {
      setFailed(true);
      return;
    }
    setFailed(false);
    setView(read.view);
  }, []);
  const load = useCallback(
    () =>
      getBrandClientLogo(brand.id)
        .catch(() => FAILED)
        .then(show),
    [brand.id, show],
  );

  useEffect(() => {
    let live = true;
    void getBrandClientLogo(brand.id)
      .catch(() => FAILED)
      .then((read) => {
        if (live) show(read);
      });
    return () => {
      live = false;
    };
  }, [brand.id, show]);

  const fail = (failure: WhiteLabelFailure | LogoUploadError) => {
    if (failure === 'read_only') openUpgrade(tActions('changeClientLogo'));
    else toast.error(tKit(`errors.${failure}`));
  };

  async function pick(file: File) {
    const uploaded = await uploadLogo(file, (type, size) =>
      prepareBrandClientLogoUpload(brand.id, type, size),
    );
    if (!uploaded.ok) return fail(uploaded.error);
    const set = await setBrandClientLogo(brand.id, uploaded.path).catch(() => FAILED);
    if (!set.ok) return fail(set.failure);
    toast.success(t('saved'));
    await load();
  }

  async function remove() {
    const set = await setBrandClientLogo(brand.id, null).catch(() => FAILED);
    if (!set.ok) return fail(set.failure);
    toast.success(t('removed'));
    await load();
  }

  return (
    <div className="space-y-2">
      {failed && !view ? (
        <p className="text-sm text-muted-foreground">{t('loadFailed')}</p>
      ) : !view ? (
        <Skeleton className="h-16 w-40" />
      ) : !view.available ? (
        <p className="text-xs text-amber-700 dark:text-amber-400">
          {t('locked', { plan: PLANS[view.requiredPlan].name })}
        </p>
      ) : (
        <>
          <LogoField
            label={t('title')}
            url={view.logoUrl}
            canEdit={view.canEdit}
            action={tActions('changeClientLogo')}
            onPick={pick}
            onRemove={remove}
          />
          {!view.canEdit && <p className="text-xs text-muted-foreground">{t('managersOnly')}</p>}
        </>
      )}
    </div>
  );
}
