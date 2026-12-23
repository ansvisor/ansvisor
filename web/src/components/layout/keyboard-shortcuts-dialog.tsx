'use client';

import { useEffect, useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import { CHAT_SHORTCUTS, shortcutLabel, useIsMac } from '@/components/chat/chat-shortcuts';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { useRouter } from '@/i18n/navigation';
import { G_WAIT_MS, globalShortcutOf } from './keyboard-shortcuts';

/** The page's search box: the first one on screen, not one in the menu. */
function pageSearchBox(): HTMLInputElement | undefined {
  return [...document.querySelectorAll<HTMLInputElement>('main input[type="search"]:enabled')].find(
    (input) => input.getClientRects().length > 0,
  );
}

/**
 * The dashboard's simple shortcuts and the dialog that lists them with Chat's
 * (#3635): `?` opens it, `/` goes to the page's search box, `g` then `p` or
 * `c` opens Prompts or Citations. None of them runs while the person types or
 * has a dialog open.
 */
export function KeyboardShortcutsDialog() {
  const t = useTranslations('keyboardShortcuts');
  const router = useRouter();
  const isMac = useIsMac();
  const [open, setOpen] = useState(false);
  const gAt = useRef(-Infinity);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const shortcut = globalShortcutOf(event, event.timeStamp - gAt.current < G_WAIT_MS);
      gAt.current = shortcut === 'g' ? event.timeStamp : -Infinity;
      if (!shortcut || shortcut === 'g' || document.querySelector('[role$="dialog"]')) return;
      if (shortcut === 'search') {
        const box = pageSearchBox();
        if (!box) return;
        box.focus();
      } else if (shortcut === 'help') {
        setOpen(true);
      } else {
        router.push(`/dashboard/${shortcut}`);
      }
      event.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [router]);

  const then = ` ${t('then')} `;
  const groups = [
    {
      title: t('general.title'),
      rows: [
        ['?', t('general.help')],
        ['/', t('general.search')],
        [`G${then}P`, t('general.prompts')],
        [`G${then}C`, t('general.citations')],
      ],
    },
    {
      title: t('chat.title'),
      rows: CHAT_SHORTCUTS.map((shortcut) => [
        shortcutLabel(shortcut, isMac),
        t(`chat.${shortcut}`),
      ]),
    },
  ];

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t('title')}</DialogTitle>
          <DialogDescription>{t('description')}</DialogDescription>
        </DialogHeader>
        {groups.map((group) => (
          <section key={group.title}>
            <h3 className="mb-2 text-xs font-medium text-muted-foreground">{group.title}</h3>
            <dl className="space-y-2">
              {group.rows.map(([keys, label]) => (
                <div key={keys} className="flex items-center justify-between gap-4">
                  <dt>{label}</dt>
                  <dd>
                    <kbd className="rounded border bg-muted px-1.5 py-0.5 font-sans text-xs text-muted-foreground">
                      {keys}
                    </kbd>
                  </dd>
                </div>
              ))}
            </dl>
          </section>
        ))}
      </DialogContent>
    </Dialog>
  );
}
