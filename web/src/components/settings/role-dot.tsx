import { cn } from '@/lib/utils';
import type { UserRole } from '@/types';

/**
 * Each role's colour, as Team & access and Menu access mark a role (the
 * redesign): a small dot before its name, in both themes.
 */
const ROLE_DOT: Record<UserRole, string> = {
  admin: 'bg-violet-500 dark:bg-violet-400',
  manager: 'bg-sky-500 dark:bg-sky-400',
  analyst: 'bg-emerald-500 dark:bg-emerald-400',
  agency_partner: 'bg-amber-500 dark:bg-amber-400',
};

/**
 * A ticked box in a role's column (Menu access), in the role's colour, so
 * each column reads as its role at a glance (owner, 30 Nov 2026).
 */
export const ROLE_CHECKBOX: Record<UserRole, string> = {
  admin:
    'data-[state=checked]:border-violet-500 data-[state=checked]:bg-violet-500 data-[state=checked]:text-white dark:data-[state=checked]:border-violet-400 dark:data-[state=checked]:bg-violet-400 dark:data-[state=checked]:text-zinc-950',
  manager:
    'data-[state=checked]:border-sky-500 data-[state=checked]:bg-sky-500 data-[state=checked]:text-white dark:data-[state=checked]:border-sky-400 dark:data-[state=checked]:bg-sky-400 dark:data-[state=checked]:text-zinc-950',
  analyst:
    'data-[state=checked]:border-emerald-500 data-[state=checked]:bg-emerald-500 data-[state=checked]:text-white dark:data-[state=checked]:border-emerald-400 dark:data-[state=checked]:bg-emerald-400 dark:data-[state=checked]:text-zinc-950',
  agency_partner:
    'data-[state=checked]:border-amber-500 data-[state=checked]:bg-amber-500 data-[state=checked]:text-white dark:data-[state=checked]:border-amber-400 dark:data-[state=checked]:bg-amber-400 dark:data-[state=checked]:text-zinc-950',
};

/** A role's dot. Decoration only: the role's name is always beside it. */
export function RoleDot({ role, className }: { role: UserRole; className?: string }) {
  return (
    <span
      aria-hidden
      data-role-dot={role}
      className={cn(
        'inline-block size-2 shrink-0 rounded-full',
        ROLE_DOT[role] ?? 'bg-muted-foreground',
        className,
      )}
    />
  );
}
