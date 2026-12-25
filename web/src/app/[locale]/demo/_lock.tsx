'use client';

import {
  createContext,
  useCallback,
  useContext,
  useState,
  type ComponentProps,
  type ReactNode,
} from 'react';
import { useTranslations } from 'next-intl';
import { Link } from '@/i18n/navigation';
import { Button } from '@/components/ui/button';
import { buttonVariants } from '@/components/ui/button-variants';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';

/** What the demo doesn't do; each has its own title in the sign-up dialog (publicDemo.lock). */
export type LockedThing =
  | 'mentions'
  | 'content'
  | 'audit'
  | 'reports'
  | 'traffic'
  | 'export'
  | 'ask'
  | 'suggestPrompts'
  | 'topics'
  | 'fanouts'
  | 'addPrompt'
  | 'suggestCompetitors'
  | 'addCompetitor'
  | 'plan'
  | 'playbook'
  | 'today'
  | 'signals'
  | 'agents'
  | 'startAction'
  | 'completeAction'
  | 'assignAction';

const LockContext = createContext<(what: LockedThing) => void>(() => {});

/** Opens the sign-up dialog for something the demo doesn't do. */
export const useDemoLock = () => useContext(LockContext);

export function DemoLockProvider({ children }: { children: ReactNode }) {
  const t = useTranslations('publicDemo');
  const [open, setOpen] = useState(false);
  // Kept while the dialog closes, so its title doesn't change on the way out.
  const [what, setWhat] = useState<LockedThing>('addPrompt');
  const show = useCallback((next: LockedThing) => {
    setWhat(next);
    setOpen(true);
  }, []);

  return (
    <LockContext.Provider value={show}>
      {children}
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="p-5 sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="pe-8 text-lg leading-snug">{t(`lock.${what}`)}</DialogTitle>
            <DialogDescription>{t('dialog.body')}</DialogDescription>
          </DialogHeader>
          <p className="text-xs text-muted-foreground">
            {t.rich('dialog.haveAccount', {
              link: (chunks) => (
                <Link href="/sign-in" className="font-medium text-foreground underline">
                  {chunks}
                </Link>
              ),
            })}
          </p>
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)}>
              {t('dialog.keepLooking')}
            </Button>
            <Link href="/sign-up" className={buttonVariants()}>
              {t('startFree')}
            </Link>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </LockContext.Provider>
  );
}

/** A button of the real page that changes something, tracks or uses AI: here it opens sign-up. */
export function LockedButton({
  what,
  ...props
}: { what: LockedThing } & Omit<ComponentProps<typeof Button>, 'onClick'>) {
  const lock = useDemoLock();
  return <Button variant="outline" {...props} onClick={() => lock(what)} />;
}
