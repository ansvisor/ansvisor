'use client';

import { useTranslations } from 'next-intl';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Separator } from '@/components/ui/separator';
import { TimeZoneField } from '@/components/settings/time-zone-field';
import { LanguageField } from '@/components/settings/language-field';

/**
 * Settings › Language & time (the redesign, 2026-11-30): the person's own
 * time zone and screens' language, each saved as it is picked, as they were
 * on Account.
 */
export function LanguageTimeSection() {
  const t = useTranslations('settings.languageTime');
  return (
    <Card data-slot="settings-language-time">
      <CardHeader>
        <CardTitle>{t('title')}</CardTitle>
        <CardDescription>{t('description')}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <TimeZoneField />
        <Separator className="my-2" />
        {/* The language of their own screens (LOC-005). */}
        <LanguageField />
      </CardContent>
    </Card>
  );
}
