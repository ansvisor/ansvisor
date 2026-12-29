'use client';

import type { ReactNode } from 'react';
import { Eye, EyeOff } from 'lucide-react';
import { HeaderIconAction } from '@/components/layout/header-icon-action';
import { Button } from '@/components/ui/button';

/**
 * An Overview section's heading, outside its card (the owner, 29 Dec 2026):
 * its name, one short detail, and an eye that hides or shows the section.
 * Hidden, the heading stays, so what brings it back is where it was.
 */
export function SectionHeading({
  title,
  detail,
  hidden,
  label,
  action,
  onToggle,
}: {
  title: string;
  detail?: ReactNode;
  hidden: boolean;
  /** What the eye does now, in words: "Hide highlights". */
  label: string;
  /** The eye's `data-action`. */
  action?: string;
  onToggle: () => void;
}) {
  const Icon = hidden ? Eye : EyeOff;
  return (
    <div
      data-slot="section-heading"
      className="flex min-h-7 items-center justify-between gap-3 text-xs text-muted-foreground"
    >
      {/* The whole line, wrapped between words, never cut (owner, 24 Dec 2026). */}
      <p className="min-w-0 break-words">
        <span className="font-medium text-foreground">{title}</span>
        {detail && <> · {detail}</>}
      </p>
      <HeaderIconAction label={label}>
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          aria-label={label}
          data-action={action}
          className="shrink-0 text-muted-foreground"
          onClick={onToggle}
        >
          <Icon className="h-3.5 w-3.5" aria-hidden />
        </Button>
      </HeaderIconAction>
    </div>
  );
}
