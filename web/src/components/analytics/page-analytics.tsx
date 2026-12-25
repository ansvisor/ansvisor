'use client';

import { usePathname } from 'next/navigation';
import { Analytics } from '@vercel/analytics/next';
import { isPublicDemoPath } from '@/lib/public-demo/path';

/** Vercel's page analytics, on every page but the public demo (/demo, #3839). */
export function PageAnalytics() {
  return isPublicDemoPath(usePathname()) ? null : <Analytics />;
}
