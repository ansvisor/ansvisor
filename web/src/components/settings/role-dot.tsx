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
