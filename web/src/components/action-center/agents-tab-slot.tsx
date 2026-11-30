'use client';

import { createContext, useContext, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

/**
 * Where Agent Center's header actions go: the Action Center's tabs row, at
 * its right (the redesign's header). AgentsTabFrame provides it; undefined
 * outside the frame, null until the row is drawn.
 */
export const AgentsTabSlotContext = createContext<HTMLElement | null | undefined>(undefined);

/** Agent Center's own header actions: at the tabs' right under AgentsTabFrame, in place outside it. */
export function AgentsTabActions({ children }: { children: ReactNode }) {
  const slot = useContext(AgentsTabSlotContext);
  if (slot === undefined) return <>{children}</>;
  return slot ? createPortal(children, slot) : null;
}
