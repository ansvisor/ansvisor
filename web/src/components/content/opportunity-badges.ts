import type { DotTone } from '@/components/ui/dot-badge';

// A content opportunity's quiet badges (the owner's mockup, idea 5): the dot
// carries the meaning. New waits for you, so it is gold; red is kept for High.

export const IMPACT_DOT: Record<string, DotTone> = { high: 'red', medium: 'amber', low: 'muted' };

export const STATUS_DOT: Record<string, DotTone> = {
  new: 'gold',
  reviewed: 'blue',
  sent: 'green',
  in_progress: 'amber',
  done: 'green',
  dismissed: 'muted',
  archived: 'muted',
};
