'use client';

import { useEffect, useRef, useState } from 'react';
import { Search, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { cn } from '@/lib/utils';

/**
 * A search as a small icon button, named by `label` (aria-label and the hover
 * tooltip above it), as on Mentions › Perception (owner, 22 Dec 2026: no
 * full-width searches). A click opens the field in its place, focused; it
 * stays open while it holds words, so a link with words arrives with it
 * open, and once the person is in it. Escape on an empty field, or the ×,
 * closes it again (the × also clears the words), and the focus goes back to
 * the button.
 */
export function CollapsedSearch({
  id,
  label,
  closeLabel,
  value,
  onChange,
  placeholder,
  className,
}: {
  /** The field's id, for a label or a test to find it. */
  id?: string;
  label: string;
  /** The ×'s name, e.g. "Close search". */
  closeLabel: string;
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
  /** Classes on the button and on the open field's box, e.g. `ms-auto`. */
  className?: string;
}) {
  const [opened, setOpened] = useState(false);
  const open = opened || value !== '';
  // Where the focus goes once the field opens or closes: into the field
  // opened by a click, back to the button when the person closes it. A field
  // open on arrival (words in the link) takes no focus.
  const focusNext = useRef<'field' | 'button' | null>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const fieldRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const target = focusNext.current;
    focusNext.current = null;
    if (target === 'field') fieldRef.current?.focus();
    else if (target === 'button') buttonRef.current?.focus();
  }, [open]);
  const close = () => {
    focusNext.current = 'button';
    setOpened(false);
    if (value !== '') onChange('');
  };

  if (!open) {
    return (
      <Tooltip>
        <TooltipTrigger
          delay={300}
          closeDelay={0}
          render={
            <Button
              ref={buttonRef}
              type="button"
              variant="outline"
              size="icon"
              aria-label={label}
              data-slot="collapsed-search"
              onClick={() => {
                focusNext.current = 'field';
                setOpened(true);
              }}
              className={cn('text-muted-foreground hover:text-foreground', className)}
            />
          }
        >
          <Search className="h-3.5 w-3.5" aria-hidden />
        </TooltipTrigger>
        <TooltipContent side="top">{label}</TooltipContent>
      </Tooltip>
    );
  }
  return (
    <div className={cn('relative w-60 max-w-full', className)} data-slot="collapsed-search">
      <Search
        className="absolute top-2.5 start-2.5 h-3.5 w-3.5 text-muted-foreground"
        aria-hidden
      />
      <Input
        ref={fieldRef}
        id={id}
        aria-label={label}
        value={value}
        // Once the person is in it, emptying the words doesn't fold it away.
        onFocus={() => setOpened(true)}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Escape' && e.currentTarget.value === '') {
            e.preventDefault();
            close();
          }
        }}
        placeholder={placeholder}
        className="h-8 ps-8 pe-8 text-xs"
      />
      <button
        type="button"
        aria-label={closeLabel}
        title={closeLabel}
        onClick={close}
        className="absolute top-1.5 end-1.5 inline-flex h-5 w-5 items-center justify-center rounded text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
      >
        <X className="h-3.5 w-3.5" aria-hidden />
      </button>
    </div>
  );
}
