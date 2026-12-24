import { Check, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import {
  AUTH_SUBMIT_DIM,
  authSubmitClass,
  type AuthSubmitState,
} from '@/components/auth/auth-field';

/**
 * An auth form's main button: dim until the form is filled, a band of light
 * while it works, a gold tick once it is done (auth-field.ts).
 *
 * Dim, not disabled: a browser's saved password reaches the page only after a
 * click, so a disabled button would stay shut over a filled-in form. The
 * fields' own `required` stops an empty submit.
 */
export function AuthSubmitButton({
  state,
  filled,
  children,
  loadingLabel,
  doneLabel,
}: {
  state: AuthSubmitState;
  /** Every field the form needs has something in it; the button is dim until then. */
  filled: boolean;
  /** The label while idle. */
  children: React.ReactNode;
  loadingLabel: string;
  /** Shown with the tick; without one the button keeps working until the page moves on. */
  doneLabel?: string;
}) {
  return (
    <Button
      type="submit"
      // Dim, yet its text keeps a 4.5:1 contrast in both themes (#3443): at
      // 30% it was 1.9:1.
      className={cn(authSubmitClass(state), state === 'idle' && !filled && AUTH_SUBMIT_DIM)}
      disabled={state !== 'idle'}
      aria-busy={state === 'loading' || undefined}
      data-state={state}
    >
      {state === 'loading' || (state === 'done' && !doneLabel) ? (
        <>
          <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
          {loadingLabel}
        </>
      ) : state === 'done' ? (
        <>
          <span className="grid size-[18px] place-items-center rounded-full bg-gold text-black/80 animate-in zoom-in-50 fade-in duration-300">
            <Check className="size-3" strokeWidth={3} aria-hidden />
          </span>
          {doneLabel}
        </>
      ) : (
        children
      )}
    </Button>
  );
}
