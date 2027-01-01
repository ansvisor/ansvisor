import type { ReactNode } from 'react';
import { headers } from 'next/headers';
import { createClient } from '@/lib/supabase/server';
import { chatAgenticEnabled } from '@/lib/chat/flag';
import { ChatAgenticProvider } from '@/components/providers/chat-agentic-provider';
import { adsEnabled } from '@/lib/ads/flag';
import { AdsProvider } from '@/components/providers/ads-provider';
import { simulationEnabled } from '@/lib/simulation/flag';
import { MenuAccessProvider } from '@/components/providers/menu-access-provider';
import { LanguageStep } from '@/components/onboarding/language-step';
import { TRANSLATED_LOCALES } from '@/i18n/locales';
import { automaticLocale } from '@/lib/i18n/resolve-locale';

/**
 * The onboarding wizard, with whether the new Chat is on for the workspace
 * (CHAT_AGENTIC), read on the server: its dashboard preview shows an item
 * only the new Chat has only where the menu will. Before the workspace exists it is on only
 * where the flag is on for every workspace (no CHAT_AGENTIC_ORGS). And
 * whether Ads is on (ADS_ENABLED, the same for every workspace), so the
 * preview shows Ads only where the menu will. And whether the customer
 * simulation is on (SIMULATION_ENABLED), for the plan step's cards.
 *
 * Before any of it, someone new who didn't choose the language of their
 * screens on the sign-up page does (profiles.ui_language is empty): nothing
 * of setup is mounted, or a trial started, until they do.
 */
export default async function OnboardingWizardLayout({ children }: { children: ReactNode }) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  const { data: profile } = user
    ? await supabase
        .from('profiles')
        .select('organization_id, onboarding_completed, ui_language')
        .eq('id', user.id)
        .maybeSingle()
    : { data: null };
  if (profile && !profile.onboarding_completed && !profile.ui_language) {
    return (
      <LanguageStep
        options={TRANSLATED_LOCALES}
        automatic={automaticLocale((await headers()).get('accept-language'))}
      />
    );
  }
  return (
    <ChatAgenticProvider enabled={chatAgenticEnabled(profile?.organization_id ?? null)}>
      <AdsProvider enabled={adsEnabled()}>
        <MenuAccessProvider hidden={[]} canManageMenus={false} simulation={simulationEnabled()}>
          {children}
        </MenuAccessProvider>
      </AdsProvider>
    </ChatAgenticProvider>
  );
}
