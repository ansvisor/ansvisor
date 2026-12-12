'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { Checkbox } from '@/components/ui/checkbox';
import { Label } from '@/components/ui/label';
import { LoadingDots } from '@/components/ui/loading-dots';
import { InfoTip } from '@/components/settings/info-tip';
import { useUserRole } from '@/hooks/use-user-role';
import { useUpgradeGate } from '@/components/providers/upgrade-gate';
import { updateBrand } from '@/lib/actions/brand';
import type { Brand } from '@/types';

/**
 * Brand settings › Tracking › Conversions from AI visits › Thank-you survey
 * (00613): after an order or a form, the snippet asks "How did you hear
 * about us?" in a small card. Off by default; saved at once, by admins and
 * managers as the conversions setting is (the brands writes allow them
 * only); the rest read it. Shown while conversions are on: the card needs
 * their tag, which then says data-s="1" (the snippet asks only on a tag
 * that does), so the site copies the tag again either way.
 */
export function SurveySetting({
  brand,
  onUpdate,
}: {
  brand: Brand;
  onUpdate: (updates: Partial<Brand>) => void;
}) {
  const t = useTranslations('brands.settings.conversions');
  const tActions = useTranslations('readOnly.actions');
  const { canManage } = useUserRole();
  // A read-only workspace (plan not active): the box opens the upgrade dialog.
  const { guard } = useUpgradeGate();
  const [on, setOn] = useState(brand.surveyEnabled === true);
  // As the brand reads now: another admin's change, or the store read again.
  const [read, setRead] = useState(brand.surveyEnabled);
  if (read !== brand.surveyEnabled) {
    setRead(brand.surveyEnabled);
    setOn(brand.surveyEnabled === true);
  }
  const [saving, setSaving] = useState(false);

  const toggle = async (next: boolean) => {
    if (!canManage) return;
    setOn(next);
    setSaving(true);
    try {
      await updateBrand(brand.id, { surveyEnabled: next });
      onUpdate({ surveyEnabled: next });
      toast.success(t(next ? 'survey.on' : 'survey.off'));
    } catch (err) {
      console.error('Failed to save the survey setting:', err);
      toast.error(t('saveFailed'));
      setOn(!next);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="flex items-start gap-3 rounded-lg border p-4" data-slot="survey-setting">
      <Checkbox
        id="survey-on"
        checked={on}
        disabled={saving || !canManage}
        onCheckedChange={guard((v: boolean) => void toggle(v === true), {
          action: tActions('changeConversions'),
        })}
      />
      <div className="min-w-0 space-y-1">
        <div className="flex items-center gap-1.5">
          <Label htmlFor="survey-on" className="font-medium">
            {t('survey.label')}
          </Label>
          <InfoTip
            label={t('survey.infoLabel')}
            text={[t('survey.infoShopify'), t('survey.infoPrivacy')]}
          />
        </div>
        <p className="text-xs text-muted-foreground">{t('survey.help')}</p>
        {on && (
          <>
            <p className="text-xs text-muted-foreground">{t('survey.details')}</p>
            {/* The snippet asks only on a tag with data-s="1": the tag below has it now. */}
            <p className="text-xs font-medium">{t('survey.retag')}</p>
          </>
        )}
        {!canManage && <p className="text-xs text-muted-foreground">{t('managersOnly')}</p>}
      </div>
      {saving && <LoadingDots className="ms-auto" />}
    </div>
  );
}
