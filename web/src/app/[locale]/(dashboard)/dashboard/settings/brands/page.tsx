import { SettingsView } from '../_settings-view';
import { loadBrandsSection } from './_load-brands';

/**
 * Settings › Brands (2026-12-01): every brand the person can see, read on
 * the server as the brands page was, in Settings.
 */
export default async function SettingsBrandsPage() {
  return <SettingsView section="brands" brands={await loadBrandsSection()} />;
}
