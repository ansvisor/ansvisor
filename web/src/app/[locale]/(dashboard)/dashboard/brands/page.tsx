import { redirect } from 'next/navigation';
import { BRANDS_SETTINGS_PATH } from '@/lib/brand-path';

// The brands list moved into Settings, as Settings › Brands (2026-12-01).
// Links to the old route (bookmarks, e-mails, Help) land there.
export default function BrandsPage() {
  redirect(BRANDS_SETTINGS_PATH);
}
