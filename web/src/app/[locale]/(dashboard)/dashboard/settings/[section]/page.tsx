'use client';

import { useParams } from 'next/navigation';
import { usePlanContext } from '@/components/providers/plan-provider';
import { SettingsView } from '../_settings-view';
import { resolveSettingsSection } from '../_sections';
import { isExtensionSettingsKey } from '@/lib/extensions/access';

/** A settings section at its own address: /dashboard/settings/ai-providers. */
export default function SettingsSectionPage() {
  const { isCloud } = usePlanContext();
  const { section } = useParams<{ section: string }>();
  const resolved = resolveSettingsSection(section, { isCloud });
  // An extension's section (x-<id>-<section>): SettingsView opens it while it is on.
  const extension = isExtensionSettingsKey(section) ? section : undefined;
  // Keyed: a link from one section's address to another's opens the new one.
  return (
    <SettingsView key={extension ?? resolved} section={resolved} extensionSection={extension} />
  );
}
