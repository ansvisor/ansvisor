'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { Building2 } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { SEGMENT_OFF, SEGMENT_ON } from '@/components/ui/segmented';
import { saveSsoSettings, type SsoSettings } from '@/lib/actions/sso-settings';
import { SSO_DEFAULT_ROLES, type SsoDefaultRole } from '@/lib/sso';
import { cn } from '@/lib/utils';

/**
 * Settings › Team & access › Company sign-in (SAML SSO, 00639; the approved
 * mockup, 2026-12-16): whether it is connected and for which domains, "Only
 * company sign-in", and the role and brands a person gets the first time
 * they sign in. Admins only; Ansvisor connects it with the company's IT
 * team, so a workspace without it is told how to ask.
 */
export function SsoSettingsCard({
  settings,
  onSaved,
}: {
  settings: SsoSettings;
  onSaved?: () => void;
}) {
  const t = useTranslations('settings.sso');
  const tRoles = useTranslations('chatAccess.roleNames');
  const [enforce, setEnforce] = useState(settings.enforce);
  const [role, setRole] = useState<SsoDefaultRole>(settings.defaultRole);
  const [scope, setScope] = useState<'all' | 'selected'>(settings.brandScope);
  const [picked, setPicked] = useState<string[]>(settings.brandIds);
  const [saving, setSaving] = useState(false);

  const changed =
    enforce !== settings.enforce ||
    role !== settings.defaultRole ||
    scope !== settings.brandScope ||
    (scope === 'selected' && [...picked].sort().join() !== [...settings.brandIds].sort().join());

  async function save() {
    setSaving(true);
    try {
      const result = await saveSsoSettings({
        enforce,
        defaultRole: role,
        brandScope: scope,
        brandIds: scope === 'selected' ? picked : [],
      });
      if (!result.ok) {
        toast.error(t(`errors.${result.reason}`));
        return;
      }
      toast.success(t('saved'));
      onSaved?.();
    } catch {
      toast.error(t('errors.failed'));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Card data-slot="sso-settings">
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Building2 className="h-4 w-4 text-muted-foreground" aria-hidden />
          {t('title')}
        </CardTitle>
        <p className="text-sm text-muted-foreground">
          {!settings.allowed
            ? t('planOnly')
            : settings.connected
              ? t('connected', { domains: settings.domains.join(', ') })
              : t('notConnected')}
        </p>
      </CardHeader>
      {settings.allowed && settings.connected ? (
        <CardContent className="space-y-5">
          <div className="flex items-start justify-between gap-4">
            <div>
              <p className="text-sm font-medium">{t('enforce')}</p>
              <p className="mt-0.5 text-sm text-muted-foreground">
                {t('enforceHint', { domains: settings.domains.join(', ') })}
              </p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={enforce}
              aria-label={t('enforce')}
              disabled={saving}
              onClick={() => setEnforce((on) => !on)}
              className={cn(
                'relative mt-0.5 h-[18px] w-[30px] shrink-0 rounded-full transition-colors focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-60',
                enforce ? 'bg-foreground' : 'bg-muted-foreground/40',
              )}
            >
              <span
                aria-hidden
                className={cn(
                  'absolute top-0.5 size-3.5 rounded-full bg-background transition-[inset-inline-start]',
                  enforce ? 'start-[14px]' : 'start-0.5',
                )}
              />
            </button>
          </div>

          <div className="flex flex-wrap gap-x-8 gap-y-3">
            <div>
              <p className="text-xs font-medium text-muted-foreground">{t('role')}</p>
              <div className="mt-1.5 flex gap-1.5" role="group" aria-label={t('role')}>
                {SSO_DEFAULT_ROLES.map((value) => (
                  <button
                    key={value}
                    type="button"
                    disabled={saving}
                    aria-pressed={role === value}
                    onClick={() => setRole(value)}
                    className={cn(
                      'h-7 rounded-full px-3 text-xs disabled:cursor-not-allowed',
                      role === value ? SEGMENT_ON : SEGMENT_OFF,
                    )}
                  >
                    {tRoles(value)}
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
                    disabled={saving}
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
            <div className="flex flex-wrap gap-2">
              {settings.brands.map((brand) => {
                const on = picked.includes(brand.id);
                return (
                  <label
                    key={brand.id}
                    className="flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs"
                  >
                    <input
                      type="checkbox"
                      checked={on}
                      disabled={saving}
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
          ) : null}

          <p className="text-xs text-muted-foreground">{t('note')}</p>

          <Button type="button" disabled={saving || !changed} onClick={() => void save()}>
            {saving ? t('saving') : t('save')}
          </Button>
        </CardContent>
      ) : null}
    </Card>
  );
}
