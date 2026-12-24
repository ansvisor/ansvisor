'use client';

import { useEffect, useRef } from 'react';
import { usePathname } from '@/i18n/navigation';
import { saveLastMode } from '@/lib/actions/chat-prefs';
import { appModeOfPath, type AppMode } from '@/lib/chat/open-in';
import { whenIdle } from '@/lib/when-idle';

/**
 * Keeps the mode the person is in, Chat or Workspace, on them as it changes
 * (chat_user_prefs.last_mode, 00572), for Settings › Appearance › Open
 * Ansvisor in › Last used. `lastMode` is the one kept already (read by the
 * dashboard's layout), so only a change is written; Settings' pages are in
 * neither mode and change nothing. Mounted once in the dashboard's layout
 * while the new Chat is on. Written while read-only and on the demo brand
 * too: it is the person's own UI state.
 */
export function AppModeRecorder({ lastMode }: { lastMode: AppMode | null }) {
  const mode = appModeOfPath(usePathname());
  const kept = useRef(lastMode);

  useEffect(() => {
    if (!mode || mode === kept.current) return;
    // Saved after the page's own reads (whenIdle): server actions run one at a time.
    return whenIdle(() => {
      const before = kept.current;
      kept.current = mode;
      saveLastMode(mode)
        .then((result) => {
          if (!result.ok) kept.current = before;
        })
        .catch(() => {
          // Offline: the next change tries again.
          kept.current = before;
        });
    });
  }, [mode]);

  return null;
}
