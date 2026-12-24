/**
 * The sign-in, sign-up and password forms' fields and buttons (the approved
 * mockup, 2026-12-05): one 48px shape with a soft warm edge and a thin gold
 * ring on focus. The main button stays dim until the form is filled, a band of
 * light crosses it while it works, and a gold tick shows once it is done.
 *
 * Plain on purpose: every auth form shares these, and the tests read them.
 */

/** A text, e-mail or password field. */
export const AUTH_FIELD =
  'h-12 rounded-[14px] ps-4 pe-4 text-[15px] md:text-[15px] border-border bg-linear-104 from-background to-muted/40 shadow-xs transition-[border-color,box-shadow,background-color] duration-200 placeholder:text-muted-foreground/70 hover:border-foreground/20 focus-visible:border-gold focus-visible:bg-background focus-visible:bg-none focus-visible:ring-4 focus-visible:ring-gold/20 dark:from-transparent dark:to-transparent';

/** Google and GitHub: the same shape as the fields. */
export const AUTH_OAUTH_BUTTON =
  'h-12 gap-2.5 rounded-[14px] text-[15px] font-medium transition-[border-color,box-shadow,background-color] duration-200 hover:border-foreground/20 hover:shadow-sm';

export type AuthSubmitState = 'idle' | 'loading' | 'done';

/**
 * The main button until the form is filled: dim, but still readable (its text
 * at least 4.5:1 on the card in both themes, #3443).
 */
export const AUTH_SUBMIT_DIM = 'opacity-70';

/** The form's main button, for each of its states. */
export function authSubmitClass(state: AuthSubmitState): string {
  const base =
    'h-12 w-full rounded-[14px] text-[15px] transition-[transform,box-shadow,opacity,background-color] duration-200 hover:ring-4 hover:ring-gold/25 active:scale-[0.985] disabled:opacity-30';
  if (state === 'loading') return `${base} glow-shine disabled:opacity-100`;
  if (state === 'done') return `${base} disabled:opacity-100`;
  return base;
}

/**
 * How strong a new password looks, 0–4: one point each for 8 characters, 12
 * characters, a digit and a symbol. A hint only; the 8-character rule is the
 * one the form enforces.
 */
export function passwordStrength(password: string): number {
  if (!password) return 0;
  const score =
    Number(password.length >= 8) +
    Number(password.length >= 12) +
    Number(/[0-9]/.test(password)) +
    Number(/[^A-Za-z0-9]/.test(password));
  return Math.max(1, score);
}
