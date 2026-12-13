'use client';

import { createContext, useContext } from 'react';

/**
 * Whether the person signed in is Ansvisor staff (STAFF_EMAILS,
 * lib/chat/staff.ts), as the dashboard layout reads it on the server: the
 * account menu then offers the staff pages. Only the yes or no reaches the
 * browser, never the list; each staff page and action checks again.
 */
const StaffContext = createContext(false);

export function StaffProvider({ staff, children }: { staff: boolean; children: React.ReactNode }) {
  return <StaffContext.Provider value={staff}>{children}</StaffContext.Provider>;
}

/** Whether the person signed in is Ansvisor staff. */
export function useIsStaff(): boolean {
  return useContext(StaffContext);
}
