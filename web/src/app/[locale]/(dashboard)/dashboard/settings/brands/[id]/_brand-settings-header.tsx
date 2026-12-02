'use client';

import { useTranslations } from 'next-intl';
import { ChevronDown, ChevronRight } from 'lucide-react';
import { Link, useRouter } from '@/i18n/navigation';
import { useBrandStore } from '@/stores/use-brand-store';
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
 * list, and the brand's name as the switcher ("Acme ⌄", 2026-12-02): it
 * opens another brand's settings, which becomes the brand the app shows.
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
        <h1 className="min-w-0 text-2xl font-bold tracking-tight">
          <DropdownMenu>
            <DropdownMenuTrigger
              aria-label={`${brand.name}, ${tBrands('switchBrand')}`}
              className="-mx-2 inline-flex max-w-full items-center gap-1.5 rounded-md px-2 py-0.5 text-start font-bold tracking-tight transition-colors hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none"
            >
              <span className="truncate">{brand.name}</span>
              <ChevronDown className="h-5 w-5 shrink-0 text-muted-foreground" aria-hidden />
            </DropdownMenuTrigger>
            <DropdownMenuContent className="w-56" align="start">
              <DropdownMenuGroup>
                <DropdownMenuLabel className="text-xs text-muted-foreground">
                  {tBrands('switchBrand')}
                </DropdownMenuLabel>
              </DropdownMenuGroup>
              <DropdownMenuSeparator />
              <BrandSwitchItems brands={brands} currentId={brand.id} onSelect={switchTo} />
            </DropdownMenuContent>
          </DropdownMenu>
        </h1>
      </div>
    </HeaderWithAiUsage>
  );
}
