import type { Metadata } from 'next';
import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { Globe } from 'lucide-react';
import { AuthShell } from '@/components/auth/auth-shell';
import { NetworkBlockedActions } from '@/components/auth/network-blocked-actions';
import { NewUserTheme } from '@/components/theme/new-user-theme';
import { ipAccessForUser } from '@/lib/ip-allowlist/access';
import { clientIpFromHeaders } from '@/lib/ip-allowlist/client-ip';
import { createClient } from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('networkBlocked');
  return { title: t('metaTitle'), robots: { index: false, follow: false } };
}

/**
 * What a signed-in person sees when their workspace's IP allowlist (00684,
 * #3491) doesn't hold the network they're on: their address, what to do,
 * and a way out. The proxy sends them here; signed out it's sign-in, and
 * once the address is allowed (on the VPN now) it's the dashboard.
 */
export default async function NetworkBlockedPage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect('/sign-in');

  const ip = clientIpFromHeaders(await headers());
  const access = await ipAccessForUser(user.id, ip);
  if (access.allowed) redirect('/dashboard');

  const { data: org } = await supabase
    .from('organizations')
    .select('name')
    .eq('id', access.organizationId)
    .maybeSingle();
  const t = await getTranslations('networkBlocked');
  const workspace = (org as { name: string } | null)?.name ?? t('yourWorkspace');

  return (
    <>
      <NewUserTheme />
      <AuthShell
        title={t('title')}
        subtitle={t.rich('subtitle', {
          workspace,
          strong: (chunks) => <span className="font-medium text-foreground">{chunks}</span>,
        })}
      >
        <div className="space-y-5 text-start" data-slot="network-blocked">
          <div className="flex items-center gap-3 rounded-[14px] border bg-muted/40 p-4">
            <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-secondary text-muted-foreground">
              <Globe className="size-5" aria-hidden />
            </span>
            <div className="min-w-0">
              <p className="text-xs text-muted-foreground">{t('yourIp')}</p>
              <p className="truncate font-mono text-[15px] font-medium" data-slot="blocked-ip">
                {ip ?? t('unknownIp')}
              </p>
            </div>
          </div>
          <p className="text-sm text-muted-foreground">{t('help')}</p>
          <NetworkBlockedActions />
        </div>
      </AuthShell>
    </>
  );
}
