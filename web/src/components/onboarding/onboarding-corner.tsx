'use client';

import { OnboardingSignOutButton } from '@/components/auth/onboarding-sign-out-button';
import { ThemeChoice } from '@/components/onboarding/theme-choice';

/**
 * Onboarding's top corner, on every step: light or dark, and Sign out. Above
 * the card, never on it: OnboardingFrame keeps the room under it free.
 */
export function OnboardingCorner() {
  return (
    <div
      data-slot="onboarding-corner"
      className="relative z-50 flex items-center justify-end gap-2 px-4 pt-3 md:fixed md:end-4 md:top-4 md:p-0"
    >
      <ThemeChoice />
      <OnboardingSignOutButton />
    </div>
  );
}
