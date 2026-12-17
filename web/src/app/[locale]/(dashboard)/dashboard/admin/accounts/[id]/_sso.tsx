'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { Copy } from 'lucide-react';
import { toast } from 'sonner';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { SEGMENT_OFF, SEGMENT_ON } from '@/components/ui/segmented';
import { Textarea } from '@/components/ui/textarea';
import { useRouter } from '@/i18n/navigation';
import { removeSsoConnection, saveSsoConnection } from '@/lib/actions/staff-sso';
import { SSO_DEFAULT_ROLES, type SsoDefaultRole } from '@/lib/sso';
import type { BrandState } from '@/lib/staff-accounts';
import type { SsoConnectionState } from '@/lib/staff-sso';
import { cn } from '@/lib/utils';

/**
 * Company sign-in (SAML SSO, 00639) on a workspace's staff page: what its IT
 * team enters in their identity provider (ACS URL and Entity ID, to copy),
 * then their metadata and e-mail domains, and the role and brands a person
 * gets the first time they sign in. Connect adds it to Supabase Auth; Save
 * changes it; Remove takes it away (people keep their accounts).
 */
export function SsoCard({
  accountId,
  brands,
  state,
}: {
  accountId: string;
  brands: BrandState[];
  state: SsoConnectionState;
}) {
  const t = useTranslations('staffAccounts.sso');
  const tErrors = useTranslations('staffAccounts.errors');
  const router = useRouter();
  const connection = state.connection;
  const [metadata, setMetadata] = useState('');
  const [domains, setDomains] = useState(connection?.domains.join(', ') ?? '');
  const [role, setRole] = useState<SsoDefaultRole>(connection?.defaultRole ?? 'analyst');
  const [scope, setScope] = useState<'all' | 'selected'>(connection?.brandScope ?? 'all');
  const [picked, setPicked] = useState<string[]>(connection?.brandIds ?? []);
  const [busy, setBusy] = useState(false);
  const [confirmRemove, setConfirmRemove] = useState(false);

  const disabled = busy || !state.allowed || !state.configured;

  async function copy(value: string) {
    try {
      await navigator.clipboard.writeText(value);
      toast.success(t('copied'));
    } catch {
      toast.error(t('copyFailed'));
    }
  }

  async function save() {
    setBusy(true);
    try {
      const result = await saveSsoConnection(accountId, {
        metadata,
        domains,
        defaultRole: role,
        brandScope: scope,
        brandIds: scope === 'selected' ? picked : [],
      });
      if (!result.ok) {
        const known = [
          'invalid',
          'not_found',
          'plan',
          'metadata',
          'domains_empty',
          'domains_invalid',
          'domains_too_many',
          'domains_public',
          'domain_taken',
          'brands',
          'not_configured',
          'rejected',
          'unreachable',
        ] as const;
        if (result.reason === 'invalid' || result.reason === 'not_found') {
          toast.error(tErrors(result.reason));
        } else if (known.includes(result.reason)) {
          toast.error(
            t(`errors.${result.reason}`, {
              domain: result.domain ?? '',
              message: result.message ?? '',
            }),
          );
        }
        return;
      }
      toast.success(connection ? t('saved') : t('connected'));
      setMetadata('');
      router.refresh();
    } catch (err) {
      toast.error(tErrors('failed', { error: err instanceof Error ? err.message : String(err) }));
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    setBusy(true);
    try {
      const result = await removeSsoConnection(accountId);
      if (!result.ok) {
        toast.error(
          result.reason === 'invalid' || result.reason === 'not_found'
            ? tErrors(result.reason)
            : t('errors.rejected', { message: result.message ?? '' }),
        );
        return;
      }
      toast.success(t('removed'));
      setConfirmRemove(false);
      setDomains('');
      router.refresh();
    } catch (err) {
      toast.error(tErrors('failed', { error: err instanceof Error ? err.message : String(err) }));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card data-slot="staff-sso">
      <CardHeader>
        <div className="flex items-start justify-between gap-3">
          <div>
            <CardTitle>{t('title')}</CardTitle>
            <p className="mt-1 text-sm text-muted-foreground">{t('description')}</p>
          </div>
          <Badge variant={connection ? 'default' : 'secondary'}>
            {connection ? t('statusOn') : t('statusOff')}
          </Badge>
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        {!state.allowed ? <p className="text-sm text-muted-foreground">{t('planOnly')}</p> : null}
        {state.allowed && !state.configured ? (
          <p className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-200">
            {t('notConfigured')}
          </p>
        ) : null}

        <div className="grid gap-3 sm:grid-cols-2">
          {(
            [
              ['acsUrl', state.acsUrl],
              ['entityId', state.entityId],
            ] as const
          ).map(([key, value]) => (
            <div key={key}>
              <p className="text-xs font-medium text-muted-foreground">{t(key)}</p>
              <div className="mt-1 flex items-center gap-2">
                <code className="min-w-0 flex-1 truncate rounded-md border bg-muted/40 px-2 py-1.5 text-xs">
                  {value}
                </code>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => void copy(value)}
                  aria-label={t('copy', { what: t(key) })}
                >
                  <Copy className="size-3.5" />
                </Button>
              </div>
            </div>
          ))}
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="staff-sso-metadata">{t('metadata')}</Label>
          <Textarea
            id="staff-sso-metadata"
            rows={3}
            value={metadata}
            disabled={disabled}
            onChange={(e) => setMetadata(e.target.value)}
            placeholder={connection ? t('metadataKeep') : t('metadataPlaceholder')}
          />
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="staff-sso-domains">{t('domains')}</Label>
          <Input
            id="staff-sso-domains"
            value={domains}
            disabled={disabled}
            onChange={(e) => setDomains(e.target.value)}
            placeholder="sirket.com, sirket.com.tr"
          />
          <p className="text-xs text-muted-foreground">{t('domainsHint')}</p>
        </div>

        <div className="flex flex-wrap gap-x-8 gap-y-3">
          <div>
            <p className="text-xs font-medium text-muted-foreground">{t('role')}</p>
            <div className="mt-1.5 flex gap-1.5" role="group" aria-label={t('role')}>
              {SSO_DEFAULT_ROLES.map((value) => (
                <button
                  key={value}
                  type="button"
                  disabled={disabled}
                  aria-pressed={role === value}
                  onClick={() => setRole(value)}
                  className={cn(
                    'h-7 rounded-full px-3 text-xs disabled:cursor-not-allowed',
                    role === value ? SEGMENT_ON : SEGMENT_OFF,
                  )}
                >
                  {t(`roles.${value}`)}
                </button>
              ))}
            </div>
          </div>
          <div>
            <p className="text-xs font-medium text-muted-foreground">{t('brands')}</p>
            <div className="mt-1.5 flex gap-1.5" role="group" aria-label={t('brands')}>
              {(['all', 'selected'] as const).map((value) => (
                <button
                  key={value}
                  type="button"
                  disabled={disabled}
                  aria-pressed={scope === value}
                  onClick={() => setScope(value)}
                  className={cn(
                    'h-7 rounded-full px-3 text-xs disabled:cursor-not-allowed',
                    scope === value ? SEGMENT_ON : SEGMENT_OFF,
                  )}
                >
                  {t(`scope.${value}`)}
                </button>
              ))}
            </div>
          </div>
        </div>

        {scope === 'selected' ? (
          brands.length === 0 ? (
            <p className="text-sm text-muted-foreground">{t('noBrands')}</p>
          ) : (
            <div className="flex flex-wrap gap-2">
              {brands.map((brand) => {
                const on = picked.includes(brand.id);
                return (
                  <label
                    key={brand.id}
                    className="flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs"
                  >
                    <input
                      type="checkbox"
                      checked={on}
                      disabled={disabled}
                      onChange={() =>
                        setPicked((list) =>
                          on ? list.filter((id) => id !== brand.id) : [...list, brand.id],
                        )
                      }
                    />
                    {brand.name}
                  </label>
                );
              })}
            </div>
          )
        ) : null}

        <p className="text-xs text-muted-foreground">{t('note')}</p>

        <div className="flex flex-wrap items-center gap-2">
          <Button type="button" disabled={disabled} onClick={() => void save()}>
            {busy ? t('working') : connection ? t('save') : t('connect')}
          </Button>
          {connection ? (
            confirmRemove ? (
              <>
                <span className="text-sm text-muted-foreground">{t('removeConfirm')}</span>
                <Button
                  type="button"
                  variant="destructive"
                  disabled={busy}
                  onClick={() => void remove()}
                >
                  {t('removeYes')}
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  disabled={busy}
                  onClick={() => setConfirmRemove(false)}
                >
                  {t('cancel')}
                </Button>
              </>
            ) : (
              <Button
                type="button"
                variant="outline"
                disabled={busy || !state.configured}
                onClick={() => setConfirmRemove(true)}
              >
                {t('remove')}
              </Button>
            )
          ) : null}
        </div>
      </CardContent>
    </Card>
  );
}
