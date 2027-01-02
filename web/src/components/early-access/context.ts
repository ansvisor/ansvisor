'use client';

import { createContext, useContext } from 'react';
import type { UpgradeDialogState } from '@/components/providers/upgrade-gate';
import type { AccessKind } from '@/lib/purchase-requests';

/** An area in early access, as its page gives it (early-access.tsx). */
export interface Early {
  area: AccessKind;
  asked: boolean;
  onAsked: () => void;
  /** Opens the ask. */
  ask: () => void;
  /** The plan's own gate: the request itself is only for a plan that is active. */
  plan: UpgradeDialogState | null;
}
export const EarlyContext = createContext<Early | null>(null);

/** Opens the ask, for what no gate holds back; null where the area is open. */
export const useEarlyAccess = (): Early['ask'] | null => useContext(EarlyContext)?.ask ?? null;
