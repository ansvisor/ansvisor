'use client';

import { useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { Loader2, Store } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { useRouter } from '@/i18n/navigation';
import { useUserRole } from '@/hooks/use-user-role';
import { useUpgradeGate } from '@/components/providers/upgrade-gate';
import { createBrand, markBrandAsEcommerce } from '@/lib/actions/brand';
import {
  claimShopifyStore,
  readShopifyClaim,
  type ShopifyClaim,
  type ShopifyClaimError,
} from '@/lib/catalog-client';
import { createClient } from '@/lib/supabase/client';
import { viewerTimeZone } from '@/lib/time-zone';
import { useBrandStore } from '@/stores/use-brand-store';

/** Where the person lands once the store is connected: its Shopify panel. */
const SHOPIFY_PANEL = '/dashboard/settings/integrations?integration=shopify';

/**
 * A Shopify store installed from Shopify (#1266), connected to a brand: one
 * the person manages, or one made from the store (its name and storefront,
 * an e-commerce brand). The claim link works once, for 30 minutes.
 */
export function ShopifyClaimCard() {
  const t = useTranslations('settings.catalog.stores.shopify.claim');
  const router = useRouter();
  const claim = useSearchParams()?.get('claim') ?? '';
  const { canManage } = useUserRole();
  const { guard } = useUpgradeGate();
  const { brands, activeBrandId, addBrand, setActiveBrand } = useBrandStore();
  const [read, setRead] = useState<ShopifyClaim | ShopifyClaimError | null>(null);
  const [brandId, setBrandId] = useState<string>('');
  const [busy, setBusy] = useState<'connect' | 'create' | null>(null);

  useEffect(() => {
    if (!claim) return;
    let cancelled = false;
    void readShopifyClaim(claim).then((result) => {
      if (!cancelled) setRead(result.ok ? result.claim : result.code);
    });
    return () => {
      cancelled = true;
    };
  }, [claim]);

  const picked = brandId || activeBrandId || brands[0]?.id || '';

  const finish = async (id: string) => {
    const done = await claimShopifyStore(claim, id);
    if (!done.ok) {
      toast.error(t(`errors.${done.code}`));
      if (done.code === 'expired') setRead('expired');
      return false;
    }
    setActiveBrand(id);
    toast.success(t('done'));
    router.push(SHOPIFY_PANEL);
    return true;
  };

  const connect = async () => {
    if (!picked) return;
    setBusy('connect');
    await finish(picked);
    setBusy(null);
  };

  /** A brand made from the store: its name and storefront, an e-commerce brand. */
  const createFromStore = async (store: ShopifyClaim) => {
    setBusy('create');
    try {
      const supabase = createClient();
      const {
        data: { user },
      } = await supabase.auth.getUser();
      const { data: profile } = user
        ? await supabase.from('profiles').select('organization_id').eq('id', user.id).single()
        : { data: null };
      if (!profile?.organization_id) throw new Error('no organization');
      const result = await createBrand({
        organizationId: profile.organization_id,
        name: store.name ?? store.shop.replace(/\.myshopify\.com$/, ''),
        domains: [{ domain: store.domain ?? store.shop, isPrimary: true }],
        browserTimeZone: viewerTimeZone(),
      });
      if ('error' in result) {
        toast.error(result.error);
        return;
      }
      addBrand(result.brand);
      await markBrandAsEcommerce(result.brand.id).catch(() => undefined);
      await finish(result.brand.id);
    } catch {
      toast.error(t('errors.brand'));
    } finally {
      setBusy(null);
    }
  };

  if (!claim) return <p className="text-sm text-muted-foreground">{t('noLink')}</p>;

  return (
    <div className="space-y-4 rounded-lg border bg-card p-5">
      <h1 className="flex items-center gap-2 text-lg font-semibold">
        <Store className="h-5 w-5" aria-hidden />
        {t('title')}
      </h1>
      {read === null ? (
        <p className="flex items-center gap-2 text-sm text-muted-foreground" role="status">
          <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
          {t('loading')}
        </p>
      ) : typeof read === 'string' ? (
        <p className="text-sm text-destructive" role="alert">
          {t(`errors.${read}`)}
        </p>
      ) : !canManage ? (
        <p className="text-sm text-muted-foreground">{t('managersOnly')}</p>
      ) : (
        <>
          <p className="text-sm text-muted-foreground">{t('intro', { shop: read.shop })}</p>
          {brands.length > 0 && (
            <form
              className="flex flex-col gap-2 sm:flex-row sm:items-end"
              onSubmit={(e) => {
                e.preventDefault();
                guard(() => void connect())();
              }}
            >
              <div className="flex-1 space-y-1">
                <Label htmlFor="shopify-claim-brand">{t('brand')}</Label>
                <select
                  id="shopify-claim-brand"
                  className="select-arrow h-9 w-full rounded-md border bg-background px-3 text-sm"
                  value={picked}
                  onChange={(e) => setBrandId(e.target.value)}
                >
                  {brands.map((brand) => (
                    <option key={brand.id} value={brand.id}>
                      {brand.name}
                    </option>
                  ))}
                </select>
              </div>
              <Button type="submit" disabled={!picked || busy !== null}>
                {busy === 'connect' && <Loader2 className="me-2 h-4 w-4 animate-spin" />}
                {t('connect')}
              </Button>
            </form>
          )}
          <div className="space-y-1 border-t pt-4">
            <Button
              type="button"
              variant={brands.length > 0 ? 'outline' : 'default'}
              disabled={busy !== null}
              onClick={guard(() => void createFromStore(read))}
            >
              {busy === 'create' && <Loader2 className="me-2 h-4 w-4 animate-spin" />}
              {busy === 'create' ? t('creating') : t('newBrand')}
            </Button>
            <p className="text-xs text-muted-foreground">
              {t('newBrandHint', {
                name: read.name ?? read.shop.replace(/\.myshopify\.com$/, ''),
                domain: read.domain ?? read.shop,
              })}
            </p>
          </div>
        </>
      )}
    </div>
  );
}
