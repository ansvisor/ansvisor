'use client';

import { EyeOff } from 'lucide-react';
import { HeaderIconAction } from '@/components/layout/header-icon-action';
import { Button } from '@/components/ui/button';

/** The hide button at a value card's top-end corner. */
export function HideCardButton({ label, onHide }: { label: string; onHide: () => void }) {
  return (
    <HeaderIconAction label={label}>
      <Button
        type="button"
        variant="ghost"
        size="icon-sm"
        aria-label={label}
        className="shrink-0 text-muted-foreground"
        onClick={onHide}
      >
        <EyeOff className="h-3.5 w-3.5" aria-hidden />
      </Button>
    </HeaderIconAction>
  );
}
