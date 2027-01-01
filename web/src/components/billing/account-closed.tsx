'use client';

import { Lock } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { Button } from '@/components/ui/button';
import { buttonVariants } from '@/components/ui/button-variants';
import { CONTACT_SALES_URL } from '@/config/plans';
import { createClient } from '@/lib/supabase/client';

/**
 * In place of the dashboard while staff keep a handed-over account closed
 * (lib/hand-over.ts): nothing of its data, a way to write to us, and out.
 */
export function AccountClosed({ name }: { name: string | null }) {
  const t = useTranslations('handOver.closed');
  return (
    <main
      data-slot="account-closed"
      className="grid min-h-svh place-items-center bg-background px-4 py-10"
    >
      <section className="w-full max-w-md rounded-xl border bg-card px-6 py-8 text-center shadow-xs">
        <div
          aria-hidden
          className="mx-auto mb-3 grid h-10 w-10 place-items-center rounded-full bg-muted"
        >
          <Lock className="h-5 w-5 text-muted-foreground" />
        </div>
        <h1 className="text-lg font-semibold tracking-tight">
          {name ? t('titleNamed', { name }) : t('title')}
        </h1>
        <p className="mt-2 text-sm text-muted-foreground">{t('body')}</p>
        <div className="mt-5 flex flex-wrap justify-center gap-2">
          <a href={CONTACT_SALES_URL} target="_blank" rel="noopener" className={buttonVariants()}>
            {t('contact')}
          </a>
          <Button
            variant="outline"
            onClick={() =>
              void createClient()
                .auth.signOut({ scope: 'local' })
                .finally(() => window.location.reload())
            }
          >
            {t('signOut')}
          </Button>
        </div>
      </section>
    </main>
  );
}
