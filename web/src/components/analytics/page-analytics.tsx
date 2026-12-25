'use client';

import { usePathname } from 'next/navigation';
import { Analytics } from '@vercel/analytics/next';
import { isPublicDemoPath } from '@/lib/public-demo/path';
import { isPublicToolPath } from '@/lib/public-tools/tools';

/** Vercel's page analytics, on every page but the public demo (/demo, #3839) and the free tools (/tools). */
export function PageAnalytics() {
  const pathname = usePathname();
  return isPublicDemoPath(pathname) || isPublicToolPath(pathname) ? null : <Analytics />;
}
