'use client';

import { useEffect } from 'react';
import { activeBrandCookie } from '@/lib/active-brand-cookie';
import { useBrandStore } from '@/stores/use-brand-store';
import type { Brand } from '@/types';

interface BrandLoaderProps {
  brands: Brand[];
}

/**
 * Hydrates the brand store with server-fetched brands on mount.
 * Placed in the dashboard layout so brands are always available.
 */
export function BrandLoader({ brands }: BrandLoaderProps) {
  const setBrands = useBrandStore((s) => s.setBrands);
  const activeBrandId = useBrandStore((s) => s.activeBrandId);

  useEffect(() => {
    setBrands(brands);
  }, [brands, setBrands]);

  // The brand on screen, for the server: /dashboard opens the home for it
  // (readMyHome), so a brand with no answers yet opens on Tracked Prompts.
  useEffect(() => {
    if (!activeBrandId) return;
    document.cookie = activeBrandCookie(activeBrandId, {
      secure: window.location.protocol === 'https:',
    });
  }, [activeBrandId]);

  // The dashboard left (signed out, say): the list is the last visit's again
  // until the next one loads it, perhaps for another account.
  useEffect(
    () => () => {
      useBrandStore.setState({ loaded: false });
    },
    [],
  );

  return null;
}
