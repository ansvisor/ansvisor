'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { authSubmitClass } from '@/components/auth/auth-field';
import { createClient } from '@/lib/supabase/client';

/**
 * The blocked page's buttons (the IP allowlist, #3491): try the dashboard
 * again (on the VPN now, say), or sign out to use another account.
 */
export function NetworkBlockedActions() {
  const t = useTranslations('networkBlocked');
  const tAuth = useTranslations('auth');
  const [signingOut, setSigningOut] = useState(false);

  async function signOut() {
    setSigningOut(true);
    const { error } = await createClient().auth.signOut();
    if (error) {
      setSigningOut(false);
      toast.error(tAuth('errors.signOutError'));
      return;
    }
    window.location.href = '/sign-in';
  }

  return (
    <div className="space-y-5">
      <Button
        type="button"
        className={authSubmitClass('idle')}
        onClick={() => {
          window.location.href = '/dashboard';
        }}
      >
        {t('retry')}
      </Button>
      <div className="text-center">
        <button
          type="button"
          onClick={() => void signOut()}
          disabled={signingOut}
          className="text-sm text-muted-foreground underline-offset-4 hover:text-primary hover:underline disabled:opacity-50"
        >
          {tAuth('signOut')}
        </button>
      </div>
    </div>
  );
}
