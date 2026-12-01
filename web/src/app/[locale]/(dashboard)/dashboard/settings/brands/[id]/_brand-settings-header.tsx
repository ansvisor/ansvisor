'use client';

import { useTranslations } from 'next-intl';
import { ChevronRight, ChevronsUpDown } from 'lucide-react';
import { Link, useRouter } from '@/i18n/navigation';
import { useBrandStore } from '@/stores/use-brand-store';
import { BrandAvatar } from '@/components/brand-avatar';
import { BrandSwitchItems } from '@/components/layout/brand-switcher';
import { HeaderWithAiUsage } from '@/components/ai-usage/ai-usage-meter';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { BRANDS_SETTINGS_PATH, brandSettingsPath } from '@/lib/brand-path';
import type { Brand } from '@/types';

/**
 * Settings › Brands › a brand (2026-12-01): "Brands › <name>" back to the
 * list, the brand's name, and a switcher that opens another brand's
 * settings, which becomes the brand the app shows, as the brand page's
 * header did.
 */
export function BrandSettingsHeader({ brand }: { brand: Brand }) {
  const t = useTranslations('settings.brandsSection');
  const tBrands = useTranslations('brands');
  const router = useRouter();
  const { brands, setActiveBrand } = useBrandStore();

  const switchTo = (brandId: string) => {
    if (brandId === brand.id) return;
    setActiveBrand(brandId);
    router.push(brandSettingsPath(brandId));
  };

  return (
    <HeaderWithAiUsage>
      <div className="space-y-2">
        <nav aria-label={t('breadcrumb')} data-slot="brand-settings-breadcrumb">
          <ol className="flex flex-wrap items-center gap-1.5 text-sm text-muted-foreground">
            <li>
              <Link href={BRANDS_SETTINGS_PATH} className="hover:text-foreground">
                {t('title')}
              </Link>
            </li>
            <li aria-hidden>
              <ChevronRight className="h-3.5 w-3.5 rtl:rotate-180" />
            </li>
            <li aria-current="page" className="min-w-0 truncate">
              {brand.name}
            </li>
          </ol>
        </nav>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h1 className="min-w-0 truncate text-2xl font-bold tracking-tight">{brand.name}</h1>
          <DropdownMenu>
            <DropdownMenuTrigger
              aria-label={tBrands('switchBrand')}
              className="inline-flex h-9 max-w-full items-center gap-2 rounded-md border bg-card px-2.5 text-sm font-medium transition-colors hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none"
            >
              <BrandAvatar
                logoUrl={brand.logoUrl}
                name={brand.name}
                domains={brand.domains}
                className="h-5 w-5 rounded bg-zinc-50 dark:bg-zinc-100"
                fallbackClassName="rounded bg-primary text-primary-foreground text-[10px] font-semibold"
                imageClassName="object-contain p-0.5"
              />
              <span className="truncate">{brand.name}</span>
              <ChevronsUpDown className="h-4 w-4 shrink-0 text-muted-foreground" />
            </DropdownMenuTrigger>
            <DropdownMenuContent className="w-56" align="end">
              <DropdownMenuGroup>
                <DropdownMenuLabel className="text-xs text-muted-foreground">
                  {tBrands('switchBrand')}
                </DropdownMenuLabel>
              </DropdownMenuGroup>
              <DropdownMenuSeparator />
              <BrandSwitchItems brands={brands} currentId={brand.id} onSelect={switchTo} />
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>
    </HeaderWithAiUsage>
  );
}
