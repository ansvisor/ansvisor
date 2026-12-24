'use client';

import { useEffect, useState } from 'react';
import { useFormatter, useNow, useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { AlertTriangle, Check, Copy, KeyRound, Loader2, RefreshCw } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { InfoTip } from '@/components/settings/info-tip';
import {
  ScimGroupsCard,
  ScimSyncLog,
  type ScimCustomRoleOption,
  type ScimTeamOption,
} from '@/components/settings/scim-groups';
import {
  GoogleConnectDialog,
  GoogleConnectionCard,
  GoogleGroupsCard,
  ProvisioningSourceCard,
} from '@/components/settings/google-workspace-section';
import { useUpgradeGate } from '@/components/providers/upgrade-gate';
import { useCaughtErrorText } from '@/hooks/use-server-error';
import {
  createScimToken,
  revokeScimToken,
  type ScimRefusalCode,
  type ScimSettings,
} from '@/lib/actions/scim';
import {
  getGoogleWorkspaceSettings,
  type GoogleWorkspaceSettings,
} from '@/lib/actions/google-workspace';
import { getScimEndpoint } from '@/lib/scim/endpoint';
import { cn } from '@/lib/utils';

/**
 * Settings › Team & access › Provisioning (SCIM), #3483 part 5 (the approved
 * mockup, screens F and G): the SCIM endpoint and the workspace's token. An
 * Admin makes the token once company sign-in is connected; it is shown once,
 * and Replace or Revoke stops it at once. With a token, the groups the
 * provider pushed (mapped to a team and a role here) and the sync log
 * follow (part 7, screen H). Admins of a plan with company sign-in only.
 */
export function ScimSection({
  settings,
  onChanged,
  onOpenSso,
  teams = [],
  customRoles = [],
}: {
  settings: ScimSettings;
  onChanged: () => void;
  /** Opens the Sign-in & security tab, where the page has tabs. */
  onOpenSso?: () => void;
  /** The workspace's teams and custom roles, for mapping a group. */
  teams?: ScimTeamOption[];
  customRoles?: ScimCustomRoleOption[];
}) {
  const t = useTranslations('settings.scim');
  const { guard } = useUpgradeGate();
  const tActions = useTranslations('readOnly.actions');
  // Reloads the groups and the log after a change here.
  const [version, setVersion] = useState(0);
  // Google Workspace (#3701): the other source, when this install has it.
  const [google, setGoogle] = useState<GoogleWorkspaceSettings | null>(null);
  const [googleVersion, setGoogleVersion] = useState(0);
  const [chosen, setChosen] = useState<'scim' | null>(null);
  const [connecting, setConnecting] = useState(false);
  useEffect(() => {
    let live = true;
    getGoogleWorkspaceSettings()
      .then((read) => live && setGoogle(read))
      .catch(() => {
        // Without it the tab offers SCIM only, as before.
      });
    return () => {
      live = false;
    };
  }, [googleVersion]);
  const googleOffered = Boolean(google?.configured);
  const connection = google?.connection ?? null;
  const changedGoogle = () => {
    setVersion((n) => n + 1);
    setGoogleVersion((n) => n + 1);
  };
  const openConnect = guard(() => setConnecting(true), { action: tActions('changeScim') });

  let body: React.ReactNode;
  if (!settings.ssoConnected) {
    body = (
      <Card data-slot="scim-steps">
        <CardContent>
          <ol className="space-y-4">
            <li className="flex flex-wrap items-start gap-3">
              <StepNumber n={1} />
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium">{t('steps.sso')}</p>
                <p className="text-sm text-muted-foreground">{t('steps.ssoText')}</p>
              </div>
              {onOpenSso && (
                <Button size="sm" variant="outline" onClick={onOpenSso}>
                  {t('steps.openSso')}
                </Button>
              )}
            </li>
            <li className="flex items-start gap-3 opacity-50">
              <StepNumber n={2} />
              <p className="text-sm font-medium">
                {googleOffered ? t('steps.tokenOrGoogle') : t('steps.token')}
              </p>
            </li>
            <li className="flex items-start gap-3 opacity-50">
              <StepNumber n={3} />
              <p className="text-sm font-medium">{t('steps.groups')}</p>
            </li>
          </ol>
        </CardContent>
      </Card>
    );
  } else if (connection) {
    body = (
      <>
        <GoogleConnectionCard
          connection={connection}
          onChanged={changedGoogle}
          onOpenConnect={openConnect}
        />
        <GoogleGroupsCard
          pending={connection.status === 'pending'}
          teams={teams}
          customRoles={customRoles}
          version={version}
          onChanged={changedGoogle}
        />
        <ScimSyncLog version={version} />
      </>
    );
  } else if (googleOffered && !settings.token && chosen !== 'scim') {
    body = <ProvisioningSourceCard onScim={() => setChosen('scim')} onGoogle={openConnect} />;
  } else {
    body = (
      <>
        <ConnectionCard
          settings={settings}
          onChanged={() => {
            setVersion((n) => n + 1);
            setGoogleVersion((n) => n + 1);
            onChanged();
          }}
        />
        {settings.token && (
          <>
            <ScimGroupsCard
              teams={teams}
              customRoles={customRoles}
              version={version}
              onChanged={() => setVersion((n) => n + 1)}
            />
            <ScimSyncLog version={version} />
          </>
        )}
      </>
    );
  }

  return (
    <div className="space-y-4" data-slot="scim">
      <p className="text-sm text-muted-foreground">{googleOffered ? t('leadGoogle') : t('lead')}</p>
      {body}
      {connecting && google?.serviceAccount && (
        <GoogleConnectDialog
          serviceAccount={google.serviceAccount}
          onClose={() => setConnecting(false)}
          onConnected={() => {
            setConnecting(false);
            changedGoogle();
          }}
        />
      )}
    </div>
  );
}

function StepNumber({ n }: { n: number }) {
  return (
    <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full border text-xs font-medium tabular-nums">
      {n}
    </span>
  );
}

function ConnectionCard({
  settings,
  onChanged,
}: {
  settings: ScimSettings;
  onChanged: () => void;
}) {
  const t = useTranslations('settings.scim');
  const tActions = useTranslations('readOnly.actions');
  const format = useFormatter();
  const now = useNow({ updateInterval: 60_000 });
  const caughtError = useCaughtErrorText();
  // A read-only workspace: making a token opens the upgrade dialog instead.
  const { guard } = useUpgradeGate();
  const [busy, setBusy] = useState<'create' | 'revoke' | null>(null);
  const [confirm, setConfirm] = useState<'replace' | 'revoke' | null>(null);
  const [revealed, setRevealed] = useState<string | null>(null);
  const endpoint = getScimEndpoint();
  const token = settings.token;

  const copy = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      toast.success(t('copied'));
    } catch {
      toast.error(t('copyFailed'));
    }
  };

  async function create() {
    setBusy('create');
    try {
      const result = await createScimToken();
      if ('error' in result) {
        toast.error(t(`errors.${result.code satisfies ScimRefusalCode}`));
        return;
      }
      setConfirm(null);
      setRevealed(result.token);
      onChanged();
    } catch (error) {
      toast.error(caughtError(error, t('errors.failed')));
    } finally {
      setBusy(null);
    }
  }

  async function revoke() {
    setBusy('revoke');
    try {
      const result = await revokeScimToken();
      setConfirm(null);
      if ('error' in result) {
        onChanged();
        return;
      }
      toast.success(t('revoked'));
      onChanged();
    } catch (error) {
      toast.error(caughtError(error, t('errors.failed')));
    } finally {
      setBusy(null);
    }
  }

  const createGuarded = guard(() => (token ? setConfirm('replace') : create()), {
    action: tActions('changeScim'),
  });

  return (
    <Card data-slot="scim-connection">
      <CardHeader>
        <div className="flex flex-wrap items-center gap-2">
          <CardTitle className="flex items-center gap-2">
            <KeyRound className="h-4 w-4 text-muted-foreground" aria-hidden />
            {t('connection')}
          </CardTitle>
          {token ? (
            <Badge
              variant="outline"
              data-status="active"
              className="border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-900/50 dark:bg-emerald-950/30 dark:text-emerald-400"
            >
              <Check aria-hidden />
              {t('active')}
            </Badge>
          ) : (
            <Badge variant="outline" data-status="off" className="text-muted-foreground">
              {t('notSetUp')}
            </Badge>
          )}
          {token && (
            <span className="text-xs text-muted-foreground">
              {token.lastUsedAt
                ? t('lastRequest', { time: format.relativeTime(new Date(token.lastUsedAt), now) })
                : t('noRequestYet')}
            </span>
          )}
        </div>
      </CardHeader>
      <CardContent className="space-y-5">
        <div className="space-y-1.5">
          <p className="text-sm font-medium">{t('endpoint')}</p>
          <div className="flex items-center gap-2 rounded-md border bg-muted/40 px-3 py-1.5">
            <code className="min-w-0 flex-1 truncate font-mono text-xs" data-slot="scim-endpoint">
              {endpoint}
            </code>
            <Button
              size="icon-xs"
              variant="ghost"
              aria-label={t('copyEndpoint')}
              onClick={() => copy(endpoint)}
            >
              <Copy className="h-3.5 w-3.5" aria-hidden />
            </Button>
          </div>
        </div>

        <div className="space-y-1.5">
          <div className="flex items-center gap-1.5">
            <p className="text-sm font-medium">{t('token')}</p>
            <InfoTip label={t('token')} text={[t('tokenTip'), t('tokenTipReplace')]} />
          </div>
          {token ? (
            <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
              <code
                className="rounded-md bg-muted px-2.5 py-1 font-mono text-xs"
                data-slot="scim-token"
              >
                scim_••••••••{token.lastFour}
              </code>
              <span className="text-xs text-muted-foreground">
                {token.createdByName
                  ? t('createdBy', {
                      date: format.dateTime(new Date(token.createdAt), {
                        month: 'short',
                        day: 'numeric',
                      }),
                      name: token.createdByName,
                    })
                  : t('created', {
                      date: format.dateTime(new Date(token.createdAt), {
                        month: 'short',
                        day: 'numeric',
                      }),
                    })}
              </span>
              <span className="ms-auto flex gap-2">
                <Button
                  size="sm"
                  variant="outline"
                  onClick={createGuarded}
                  disabled={busy !== null}
                >
                  <RefreshCw className="me-1 h-3.5 w-3.5" aria-hidden />
                  {t('replace')}
                </Button>
                <Button
                  size="sm"
                  variant="destructive"
                  onClick={() => setConfirm('revoke')}
                  disabled={busy !== null}
                >
                  {t('revoke')}
                </Button>
              </span>
            </div>
          ) : (
            <div className="flex flex-wrap items-center gap-3">
              <Button size="sm" onClick={createGuarded} disabled={busy !== null}>
                {busy === 'create' ? (
                  <Loader2 className="me-1 h-3.5 w-3.5 animate-spin" aria-hidden />
                ) : (
                  <KeyRound className="me-1 h-3.5 w-3.5" aria-hidden />
                )}
                {t('create')}
              </Button>
              <span className="text-xs text-muted-foreground">{t('createHint')}</span>
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-start justify-between gap-3 border-t pt-4">
          <div className="min-w-0 flex-1">
            <p className="text-sm font-medium">{t('removed')}</p>
            <p className="text-sm text-muted-foreground">{t('removedText')}</p>
          </div>
          <Badge variant="outline">{t('removeAccess')}</Badge>
        </div>
      </CardContent>

      <Dialog open={confirm !== null} onOpenChange={(open) => !open && setConfirm(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>
              {confirm === 'revoke' ? t('confirmRevokeTitle') : t('confirmReplaceTitle')}
            </DialogTitle>
            <DialogDescription>
              {confirm === 'revoke' ? t('confirmRevokeText') : t('confirmReplaceText')}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <DialogClose render={<Button variant="outline" disabled={busy !== null} />}>
              {t('cancel')}
            </DialogClose>
            <Button
              variant={confirm === 'revoke' ? 'destructive' : 'default'}
              disabled={busy !== null}
              onClick={confirm === 'revoke' ? revoke : create}
            >
              {busy !== null && <Loader2 className="me-1 h-3.5 w-3.5 animate-spin" aria-hidden />}
              {confirm === 'revoke' ? t('revoke') : t('replace')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={revealed !== null} onOpenChange={(open) => !open && setRevealed(null)}>
        <DialogContent className="sm:max-w-lg" data-slot="scim-token-dialog">
          <DialogHeader>
            <DialogTitle>{t('dialog.title')}</DialogTitle>
            <DialogDescription>{t('dialog.description')}</DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="flex items-center gap-2 rounded-md border bg-muted/40 p-2">
              <code className="ph-no-capture min-w-0 flex-1 break-all font-mono text-xs">
                {revealed}
              </code>
              <Button
                size="sm"
                variant="outline"
                onClick={() => revealed && copy(revealed)}
                className="shrink-0"
              >
                <Copy className="me-1 h-3.5 w-3.5" aria-hidden />
                {t('dialog.copy')}
              </Button>
            </div>
            <p className="text-xs text-muted-foreground">{t('dialog.scope')}</p>
            <div
              className={cn(
                'flex gap-2 rounded-lg border px-3 py-2 text-sm',
                'border-amber-200 bg-amber-50 text-amber-900 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-200',
              )}
            >
              <AlertTriangle
                className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-500"
                aria-hidden
              />
              <div>
                <p className="font-medium">{t('dialog.keepTitle')}</p>
                <p>{t('dialog.keepText')}</p>
              </div>
            </div>
          </div>
          <DialogFooter>
            <DialogClose render={<Button />}>{t('dialog.done')}</DialogClose>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  );
}
