'use client';

import { useEffect } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { Building2, ChevronRight, Crown, Plus } from 'lucide-react';
import { Link } from '@/i18n/navigation';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { BrandAvatar } from '@/components/brand-avatar';
import { AddBrandLink } from '@/components/dashboard/add-brand-link';
import { useBrandStore } from '@/stores/use-brand-store';
import { ADD_ONS_HREF } from '@/lib/billing/add-on-links';
import { brandSettingsPath } from '@/lib/brand-path';
import { pickOnOpen } from '@/lib/brand-prompts-link';
import { regionLabel } from '@/lib/region';
import type { Brand } from '@/types';

/** What Settings › Brands shows, read on the server (settings/brands/_load-brands.ts). */
export interface BrandsSectionData {
  /** The brands the person can see (brand-level access, 00390); a hidden demo brand left out. */
  brands: Brand[];
  /** Admins and managers add brands (brands: admin/manager insert). */
  canManage: boolean;
  /** The organization's brands the plan counts: every one, never the demo brand. */
  counted: number;
  /** The plan's brands; -1 for no limit. */
  maxBrands: number;
  canAddBrand: boolean;
  /** At the limit on the cloud: Add brand leads to more brands. */
  needsUpgrade: boolean;
  /** Growth at its limit buys an extra brand (00546) instead of upgrading. */
  brandAddOn: boolean;
  /** Each brand's tracked prompts; a brand whose count failed isn't in it. */
  promptCounts: Record<string, number>;
}

/** The language a brand's answers are read in, named in the screens' language. */
function languageName(code: string | undefined, locale: string): string | null {
  if (!code) return null;
  try {
    return new Intl.DisplayNames([locale], { type: 'language', fallback: 'none' }).of(code) ?? null;
  } catch {
    return null;
  }
}

/**
 * Settings › Brands (2026-12-01): every brand the person can see, in one
 * list, each row opening that brand's settings. It took the place of the
 * brands page (/dashboard/brands): Add brand and the plan's brand limit stay
 * as they were there.
 */
export function BrandsSection(props: BrandsSectionData) {
  const { brands, canManage, counted, maxBrands } = props;
  const t = useTranslations('settings.brandsSection');
  const locale = useLocale();
  const { setBrands, setActiveBrand } = useBrandStore();

  // The list read now is the one the app shows, as the brands page did.
  useEffect(() => {
    setBrands(brands);
  }, [brands, setBrands]);

  return (
    <Card>
      <CardHeader>
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0">
            <CardTitle>{t('title')}</CardTitle>
            <CardDescription>{t('description')}</CardDescription>
          </div>
          {canManage && <AddBrandButton {...props} />}
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        {brands.length === 0 ? (
          <EmptyState canManage={canManage} />
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{t('columns.brand')}</TableHead>
                <TableHead>{t('columns.domain')}</TableHead>
                <TableHead>{t('columns.market')}</TableHead>
                <TableHead className="text-end">{t('columns.prompts')}</TableHead>
                <TableHead>{t('columns.status')}</TableHead>
                <TableHead>
                  <span className="sr-only">{t('columns.open')}</span>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {brands.map((brand) => {
                const href = brandSettingsPath(brand.id);
                // The brand opened becomes the one the app shows, in a new tab too.
                const pick = pickOnOpen(() => setActiveBrand(brand.id));
                const domain = brand.domains.find((d) => d.isPrimary)?.domain ?? '';
                const market = [
                  brand.region ? regionLabel(brand.region, locale) : null,
                  languageName(brand.language, locale),
                ]
                  .filter(Boolean)
                  .join(' · ');
                const prompts = props.promptCounts[brand.id];
                return (
                  <TableRow key={brand.id} data-brand-row={brand.id}>
                    <TableCell>
                      <Link
                        href={href}
                        {...pick}
                        className="flex items-center gap-2.5 font-medium hover:underline"
                      >
                        <BrandAvatar
                          logoUrl={brand.logoUrl}
                          name={brand.name}
                          domains={brand.domains}
                          className="h-7 w-7 rounded-md bg-zinc-50 dark:bg-zinc-100"
                          fallbackClassName="rounded-md bg-primary text-primary-foreground text-xs font-semibold"
                          imageClassName="object-contain p-0.5"
                        />
                        <span className="truncate">{brand.name}</span>
                      </Link>
                    </TableCell>
                    <TableCell className="text-muted-foreground">{domain}</TableCell>
                    <TableCell className="text-muted-foreground">{market}</TableCell>
                    <TableCell className="text-end tabular-nums">
                      {prompts === undefined ? '—' : prompts}
                    </TableCell>
                    <TableCell>
                      {brand.staffStoppedAt ? (
                        <Badge
                          variant="outline"
                          data-slot="brand-stopped"
                          className="border-red-500/40 text-red-700 dark:border-red-400/40 dark:text-red-400"
                        >
                          {t('stopped')}
                        </Badge>
                      ) : brand.isActive ? (
                        <Badge
                          variant="outline"
                          className="border-emerald-600/40 text-emerald-700 dark:border-emerald-400/40 dark:text-emerald-400"
                        >
                          {t('tracking')}
                        </Badge>
                      ) : (
                        <Badge
                          variant="outline"
                          className="border-amber-500/40 text-amber-700 dark:text-amber-400"
                        >
                          {t('paused')}
                        </Badge>
                      )}
                    </TableCell>
                    <TableCell className="text-end">
                      <Link
                        href={href}
                        {...pick}
                        aria-label={t('openLabel', { name: brand.name })}
                        className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-sm font-medium text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
                      >
                        {t('open')}
                        <ChevronRight className="h-4 w-4 rtl:rotate-180" aria-hidden />
                      </Link>
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        )}
        {maxBrands !== -1 && (
          <p data-slot="brands-plan-line" className="text-sm text-muted-foreground">
            {t('planLine', { count: counted, max: maxBrands })}
          </p>
        )}
      </CardContent>
    </Card>
  );
}

/**
 * Add brand, as the brands page had it: the new brand's page with room on
 * the plan; at the limit on the cloud, a brand added to Growth's plan or an
 * upgrade in Billing; nothing on a full self-hosted install.
 */
function AddBrandButton({ canAddBrand, needsUpgrade, brandAddOn }: BrandsSectionData) {
  const t = useTranslations('brands');
  if (canAddBrand) {
    return (
      <AddBrandLink>
        <Button className="gap-2">
          <Plus className="h-4 w-4" />
          {t('addBrand')}
        </Button>
      </AddBrandLink>
    );
  }
  if (needsUpgrade && brandAddOn) {
    return (
      <AddBrandLink href={ADD_ONS_HREF}>
        <Button variant="outline" className="gap-2">
          <Plus className="h-4 w-4" />
          {t('addBrandAddOn')}
        </Button>
      </AddBrandLink>
    );
  }
  if (needsUpgrade) {
    return (
      <AddBrandLink href="/dashboard/settings/billing">
        <Button variant="outline" className="gap-2">
          <Crown className="h-4 w-4" />
          {t('addBrand')}
        </Button>
      </AddBrandLink>
    );
  }
  return null;
}

function EmptyState({ canManage }: { canManage: boolean }) {
  const t = useTranslations('brands');
  return (
    <div className="flex flex-col items-center justify-center rounded-xl border border-dashed py-16 text-center">
      <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-full bg-muted">
        <Building2 className="h-7 w-7 text-muted-foreground" />
      </div>
      <h2 className="text-lg font-semibold">{t('noBrands')}</h2>
      <p className="mt-1 max-w-sm text-sm text-muted-foreground">{t('noBrandsDescription')}</p>
      {canManage && (
        <AddBrandLink className="mt-6">
          <Button className="gap-2">
            <Plus className="h-4 w-4" />
            {t('addBrand')}
          </Button>
        </AddBrandLink>
      )}
    </div>
  );
}
