import { cn } from '@/lib/utils';

/**
 * Onboarding's page shell: the wizard step sits in a card over a blurred
 * preview of the dashboard it is setting up. Below md the preview is dropped
 * and the step fills the screen as a plain page — a blurred sidebar has no
 * room to read as a dashboard on a phone.
 */
export function OnboardingFrame({
  preview,
  width,
  badge,
  steps,
  children,
}: {
  preview: React.ReactNode;
  /** The card's top right: the plan setup is on (OnboardingPlanBadge). */
  badge?: React.ReactNode;
  /** Where setup is, at the start of the card's top row (SetupSteps). */
  steps?: React.ReactNode;
  /**
   * Sized to the step's own content column, so no step floats in empty card.
   * 'wide' is setup's steps 1-5: one size on each, height too, so the card
   * doesn't jump from step to step (owner, 12 Dec 2026); a longer step
   * scrolls inside it.
   */
  width: 'narrow' | 'medium' | 'wide';
  children: React.ReactNode;
}) {
  return (
    <div className="relative min-h-svh">
      <div
        aria-hidden
        inert
        className="pointer-events-none fixed inset-0 hidden select-none overflow-hidden bg-background md:block"
      >
        {/* At the window's own size, never scaled up: a scale that hid the
            blur's soft edge cut off the menu's left side, its headings with
            it (owner, 12 Dec 2026). The edge blurs into the page's colour
            under it, which the menu and the page are within a shade of. */}
        <div className="h-full w-full blur-[3px]">{preview}</div>
        <div className="absolute inset-0 bg-background/50" />
      </div>

      {/* The top corner (light or dark, Sign out: the layout's) sits above the
          card: md:pt-16 keeps the card under it, never beneath it. */}
      <div className="relative flex min-h-svh flex-col md:px-8 md:pt-16 md:pb-8">
        <div
          data-slot="onboarding-card"
          className={cn(
            // The outline is stronger in dark, where the default one is lost on the backdrop.
            'm-auto flex w-full flex-col bg-background md:rounded-2xl md:border md:shadow-2xl dark:border-white/20',
            // One height on every step, kept inside the screen (6rem: the
            // padding above and below). The step scrolls inside it (SetupStep),
            // so its bar and main button always show (owner, 14 Dec 2026).
            width === 'wide' &&
              'md:h-[min(46rem,calc(100svh-6rem))] md:max-w-5xl md:overflow-hidden',
            width === 'medium' && 'md:max-w-3xl',
            width === 'narrow' && 'md:max-w-xl',
          )}
        >
          {(badge || steps) && (
            <div className="flex items-center gap-4 px-6 pt-5 md:px-10 md:pt-6">
              {steps}
              {badge && <div className="ms-auto shrink-0">{badge}</div>}
            </div>
          )}
          {children}
        </div>
      </div>
    </div>
  );
}
