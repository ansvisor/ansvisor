'use client';

import { useEffect, useId, useState } from 'react';
import { useFormatter, useNow, useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { AlertTriangle, GitPullRequest, Loader2, Unplug } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Skeleton } from '@/components/ui/skeleton';
import { useUpgradeGate } from '@/components/providers/upgrade-gate';
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import { useUserRole } from '@/hooks/use-user-role';
import {
  GITHUB_FIELDS,
  GITHUB_FRAMEWORKS,
  GITHUB_PRESETS,
  connectGitHub,
  disconnectGitHub,
  githubPathOf,
  readGitHub,
  readGitHubBranches,
  saveGitHubSettings,
  type GitHubConnection,
  type GitHubFramework,
  type GitHubSettings,
} from '@/lib/github-client';
import { frictionFlow } from '@/lib/friction-events';
import { cn } from '@/lib/utils';
import { useBrandStore } from '@/stores/use-brand-store';
import { useReportIntegration } from './integration-status';

/** A token that ends within this long is flagged on the card. */
const EXPIRY_WARNING_MS = 7 * 24 * 60 * 60 * 1000;

/**
 * Send to CMS → GitHub (#3473; 00695): the active brand's repository. Admins
 * and managers connect it with a fine-grained access token limited to it,
 * pick where pages go (the branch pull requests go into, the folder, the
 * file name, the live address, the front matter keys), change the token and
 * disconnect; members see where pages go. Pages go as pull requests on new
 * branches: merging is the person's, on GitHub.
 */
export function GitHubCard() {
  const t = useTranslations('settings.github');
  const format = useFormatter();
  // For the token's expiry: read again each hour, so a card left open still warns.
  const now = useNow({ updateInterval: 60 * 60 * 1000 }).getTime();
  const { activeBrandId, brands } = useBrandStore();
  const { canManage } = useUserRole();
  // A read-only workspace's refusal opens the upgrade dialog, not a toast.
  // Disconnect stays open: it ends an access, it starts nothing.
  const { guard, openUpgrade } = useUpgradeGate();
  const tActions = useTranslations('readOnly.actions');
  const brand = brands.find((b) => b.id === activeBrandId) ?? null;

  const [read, setRead] = useState<{
    brandId: string;
    configured: boolean;
    connection: GitHubConnection | null;
    failed: boolean;
  } | null>(null);
  // Replacing the token, or editing where pages go, for the brand it was asked for.
  const [mode, setMode] = useState<{ brandId: string; kind: 'token' | 'where' } | null>(null);
  const [branches, setBranches] = useState<string[] | null>(null);
  const [disconnecting, setDisconnecting] = useState(false);

  useEffect(() => {
    if (!activeBrandId) return;
    let cancelled = false;
    readGitHub(activeBrandId).then((result) => {
      if (cancelled) return;
      setRead(
        result.ok
          ? {
              brandId: activeBrandId,
              configured: result.configured,
              connection: result.connection,
              failed: false,
            }
          : { brandId: activeBrandId, configured: true, connection: null, failed: true },
      );
    });
    return () => {
      cancelled = true;
    };
  }, [activeBrandId]);

  const current = read?.brandId === activeBrandId ? read : null;
  const connection = current?.connection ?? null;
  const editing = mode?.brandId === activeBrandId ? mode.kind : null;
  const setConnection = (next: GitHubConnection | null) =>
    setRead((r) => (r && r.brandId === activeBrandId ? { ...r, connection: next } : r));
  const ready = connection?.status === 'connected' && connection.settings !== null;

  // Its state for its card on Settings › Integrations, as this card reads it.
  useReportIntegration(
    'github',
    !activeBrandId
      ? { state: 'no_brand' }
      : !current
        ? { state: 'checking' }
        : current.failed
          ? { state: 'unavailable' }
          : !current.configured
            ? { state: 'not_configured' }
            : !connection
              ? { state: 'not_connected' }
              : connection.status === 'auth_failed'
                ? { state: 'attention', label: t('refused') }
                : !connection.settings
                  ? { state: 'attention', label: t('notReady') }
                  : { state: 'connected', meta: connection.repository },
  );

  const expiresAt = connection?.tokenExpiresAt ? new Date(connection.tokenExpiresAt) : null;
  const expiryText = expiresAt ? format.dateTime(expiresAt, { dateStyle: 'medium' }) : null;
  const expired = expiresAt ? expiresAt.getTime() <= now : false;
  const expiringSoon =
    expiresAt && !expired ? expiresAt.getTime() - now < EXPIRY_WARNING_MS : false;

  const openWhere = async () => {
    if (!activeBrandId) return;
    setMode({ brandId: activeBrandId, kind: 'where' });
    setBranches(null);
    const result = await readGitHubBranches(activeBrandId);
    setBranches(result.ok ? result.branches : []);
  };

  const disconnect = async () => {
    if (!activeBrandId) return;
    setDisconnecting(true);
    const result = await disconnectGitHub(activeBrandId);
    setDisconnecting(false);
    if (!result.ok) {
      if (result.code === 'subscription') openUpgrade();
      else toast.error(t(`errors.${result.code}`));
      return;
    }
    setConnection(null);
    setMode(null);
    toast.success(t('disconnected'));
  };

  const pagesGoTo = connection?.settings
    ? t('pagesGoTo', {
        folder: connection.settings.folder || t('rootFolder'),
        repository: connection.repository,
        branch: connection.settings.branch,
      })
    : '';

  return (
    <div className="space-y-4 rounded-lg border bg-card p-4">
      <div className="flex items-start gap-3">
        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-md border bg-muted/50">
          <GitPullRequest className="h-5 w-5 text-muted-foreground" />
        </div>
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <p className="text-sm font-medium">{t('title')}</p>
            {ready && (
              <Badge
                variant="outline"
                className="border-emerald-500/30 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400"
              >
                {t('connected')}
              </Badge>
            )}
            {connection && !ready && (
              <Badge
                variant="outline"
                className="border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-400"
              >
                {connection.status === 'auth_failed' ? t('refused') : t('notReady')}
              </Badge>
            )}
          </div>
          <p className="text-sm text-muted-foreground">
            {brand ? t('description', { brand: brand.name }) : t('noBrand')}
          </p>
          {connection && (
            <p className="mt-1 text-xs text-muted-foreground [overflow-wrap:anywhere]">
              {t('repository', { repository: connection.repository })}
              {' · '}
              {t('account', { account: connection.account })}
              {expiryText && (
                <>
                  {' · '}
                  {t('expires', { date: expiryText })}
                </>
              )}
            </p>
          )}
          {canManage && connection && current?.configured && (
            <div className="mt-3 flex flex-wrap items-center gap-2">
              {connection.status === 'connected' && editing !== 'where' && (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={guard(() => void openWhere(), { action: tActions('connectCms') })}
                >
                  {t('edit')}
                </Button>
              )}
              {connection.status === 'connected' && editing !== 'token' && (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={guard(
                    () => activeBrandId && setMode({ brandId: activeBrandId, kind: 'token' }),
                    { action: tActions('connectCms') },
                  )}
                >
                  {t('replace')}
                </Button>
              )}
              <Dialog>
                <DialogTrigger
                  render={
                    <Button
                      variant="outline"
                      size="sm"
                      className="gap-2"
                      disabled={disconnecting}
                    />
                  }
                >
                  {disconnecting ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Unplug className="h-3.5 w-3.5" />
                  )}
                  {t('disconnect')}
                </DialogTrigger>
                <DialogContent className="sm:max-w-sm">
                  <DialogHeader>
                    <DialogTitle>{t('disconnectTitle')}</DialogTitle>
                    <DialogDescription>{t('disconnectDescription')}</DialogDescription>
                  </DialogHeader>
                  <DialogFooter>
                    <DialogClose render={<Button variant="outline" />}>{t('cancel')}</DialogClose>
                    <DialogClose render={<Button variant="destructive" onClick={disconnect} />}>
                      {t('disconnect')}
                    </DialogClose>
                  </DialogFooter>
                </DialogContent>
              </Dialog>
            </div>
          )}
        </div>
      </div>

      {!activeBrandId ? null : !current ? (
        <Skeleton className="h-16 w-full" />
      ) : current.failed ? (
        <p className="text-sm text-muted-foreground">{t('unavailable')}</p>
      ) : !current.configured ? (
        <p className="text-sm text-muted-foreground">{t('notConfigured')}</p>
      ) : !canManage ? (
        <p className="text-sm text-muted-foreground [overflow-wrap:anywhere]">
          {!connection
            ? t('notConnectedMember')
            : connection.status === 'auth_failed'
              ? t('refusedMember')
              : !connection.settings
                ? t('notReadyMember')
                : pagesGoTo}
        </p>
      ) : !connection || connection.status === 'auth_failed' || editing === 'token' ? (
        <div className="space-y-3">
          {connection?.status === 'auth_failed' && (
            <div className="flex items-start gap-2 rounded-md border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-300">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{t('refusedNote')}</span>
            </div>
          )}
          <TokenForm
            brandId={activeBrandId}
            initial={connection?.repository ?? ''}
            onCancel={editing === 'token' ? () => setMode(null) : undefined}
            onConnected={(next, nextBranches) => {
              setConnection(next);
              setBranches(nextBranches);
              // A new repository picks where its pages go next; the same one keeps its own.
              setMode(next.settings ? null : { brandId: activeBrandId, kind: 'where' });
              if (!next.settings) setBranches(nextBranches);
            }}
          />
        </div>
      ) : editing === 'where' || !connection.settings ? (
        <WhereForm
          brandId={activeBrandId}
          connection={connection}
          branches={branches}
          onCancel={connection.settings ? () => setMode(null) : undefined}
          onSaved={(next) => {
            setConnection(next);
            setMode(null);
          }}
        />
      ) : (
        <div className="space-y-3">
          <p className="text-sm text-muted-foreground [overflow-wrap:anywhere]">{pagesGoTo}</p>
          {(expired || expiringSoon) && expiryText && (
            <div className="flex items-start gap-2 rounded-md border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-300">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>
                {expired
                  ? t('expired', { date: expiryText })
                  : t('expiringSoon', { date: expiryText })}
              </span>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

/** cms_connect: the Connect below, until the CMS is connected. */
const CONNECT = frictionFlow('cms_connect', { target: 'github' });

/** The repository and a fine-grained token: the token goes to the API once, never shown again. */
function TokenForm({
  brandId,
  initial,
  onConnected,
  onCancel,
}: {
  brandId: string;
  initial: string;
  onConnected: (connection: GitHubConnection, branches: string[]) => void;
  onCancel?: () => void;
}) {
  const t = useTranslations('settings.github');
  const { guard, openUpgrade } = useUpgradeGate();
  const tActions = useTranslations('readOnly.actions');
  const [repository, setRepository] = useState(initial);
  const [token, setToken] = useState('');
  const [connecting, setConnecting] = useState(false);
  const id = useId();
  const ready = repository.trim() && token.trim();

  const connect = async () => {
    setConnecting(true);
    CONNECT.started();
    const result = await connectGitHub(brandId, {
      repository: repository.trim(),
      token: token.trim(),
    });
    setConnecting(false);
    if (!result.ok) {
      CONNECT.failed(result.code);
      if (result.code === 'subscription') openUpgrade();
      else toast.error(t(`errors.${result.code}`));
      return;
    }
    CONNECT.completed();
    setToken('');
    toast.success(t('connectedToast'));
    onConnected(result.connection, result.branches);
  };
  const submit = guard(() => void connect(), { action: tActions('connectCms') });

  return (
    <form
      className="space-y-3"
      onSubmit={(e) => {
        e.preventDefault();
        if (ready && !connecting) submit();
      }}
    >
      <div className="grid gap-3">
        <div className="space-y-1.5">
          <Label htmlFor={`${id}-repository`}>{t('repositoryLabel')}</Label>
          <Input
            id={`${id}-repository`}
            autoComplete="off"
            spellCheck={false}
            value={repository}
            onChange={(e) => setRepository(e.target.value)}
            placeholder={t('repositoryPlaceholder')}
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor={`${id}-token`}>{t('tokenLabel')}</Label>
          <Input
            id={`${id}-token`}
            aria-describedby={`${id}-hint`}
            type="password"
            // Not a sign-in to Ansvisor: no saved password is offered here.
            autoComplete="new-password"
            spellCheck={false}
            value={token}
            onChange={(e) => setToken(e.target.value)}
            placeholder={t('tokenPlaceholder')}
          />
        </div>
      </div>
      <p id={`${id}-hint`} className="text-xs text-muted-foreground">
        {t('tokenHint')}
      </p>
      <div className="flex flex-wrap gap-2">
        <Button type="submit" size="sm" className="h-9 gap-2" disabled={!ready || connecting}>
          {connecting && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
          {connecting ? t('connecting') : t('connect')}
        </Button>
        {onCancel && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="h-9"
            disabled={connecting}
            onClick={onCancel}
          >
            {t('cancel')}
          </Button>
        )}
      </div>
    </form>
  );
}

/** A sample page for the preview: today's date, a slug of its own. */
const SAMPLE_SLUG = 'your-page';

/** Where pages go: branch, framework, folder, file name, live address and front matter keys, previewed. */
function WhereForm({
  brandId,
  connection,
  branches,
  onSaved,
  onCancel,
}: {
  brandId: string;
  connection: GitHubConnection;
  /** The repository's branches; null while read, [] when they couldn't be. */
  branches: string[] | null;
  onSaved: (connection: GitHubConnection) => void;
  onCancel?: () => void;
}) {
  const t = useTranslations('settings.github');
  const tw = useTranslations('settings.github.where');
  const { guard, openUpgrade } = useUpgradeGate();
  const tActions = useTranslations('readOnly.actions');
  const [form, setForm] = useState<GitHubSettings>(
    () =>
      connection.settings ?? {
        framework: 'astro',
        branch: 'main',
        ...GITHUB_PRESETS.astro,
        liveUrl: 'https://example.com/blog/{slug}',
      },
  );
  const [saving, setSaving] = useState(false);
  const id = useId();
  const [date] = useState(() => new Date().toISOString().slice(0, 10));
  const set = (patch: Partial<GitHubSettings>) => setForm((f) => ({ ...f, ...patch }));
  const pickFramework = (framework: GitHubFramework) =>
    set({ framework, ...GITHUB_PRESETS[framework], keys: { ...GITHUB_PRESETS[framework].keys } });
  const ready = form.branch.trim() && form.fileName.trim() && form.liveUrl.trim();

  const save = async () => {
    setSaving(true);
    const result = await saveGitHubSettings(brandId, {
      ...form,
      branch: form.branch.trim(),
      folder: form.folder.trim().replace(/^\/+|\/+$/g, ''),
      fileName: form.fileName.trim(),
      liveUrl: form.liveUrl.trim(),
    });
    setSaving(false);
    if (!result.ok) {
      if (result.code === 'subscription') openUpgrade();
      else toast.error(result.message ?? t(`errors.${result.code}`));
      return;
    }
    toast.success(tw('saved'));
    onSaved(result.connection);
  };
  const submit = guard(() => void save(), { action: tActions('connectCms') });

  const preview = [
    '---',
    ...GITHUB_FIELDS.flatMap((field) => {
      const key = form.keys[field].trim();
      const value = {
        title: tw('previewTitle'),
        description: tw('previewDescription'),
        date,
        author: tw('previewAuthor'),
        slug: SAMPLE_SLUG,
      }[field];
      return key ? [`${key}: ${JSON.stringify(value)}`] : [];
    }),
    '---',
    '',
    tw('previewBody'),
  ].join('\n');
  const field = (name: string) => `${id}-${name}`;

  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        if (ready && !saving) submit();
      }}
    >
      <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
        {tw('title')}
      </p>
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor={field('branch')}>{tw('branch')}</Label>
          <Input
            id={field('branch')}
            list={field('branches')}
            autoComplete="off"
            spellCheck={false}
            value={form.branch}
            onChange={(e) => set({ branch: e.target.value })}
          />
          <datalist id={field('branches')}>
            {(branches ?? []).map((b) => (
              <option key={b} value={b} />
            ))}
          </datalist>
          {branches !== null && branches.length === 0 && (
            <p className="text-xs text-muted-foreground">{tw('branchesFailed')}</p>
          )}
        </div>
        <div className="space-y-1.5">
          <p id={field('framework')} className="text-sm font-medium">
            {tw('framework')}
          </p>
          <div
            role="radiogroup"
            aria-labelledby={field('framework')}
            className="flex flex-wrap gap-1.5"
          >
            {GITHUB_FRAMEWORKS.map((framework) => (
              <button
                key={framework}
                type="button"
                role="radio"
                aria-checked={form.framework === framework}
                onClick={() => pickFramework(framework)}
                className={cn(
                  'rounded-full border px-2.5 py-1 text-xs transition-colors hover:bg-muted/50',
                  form.framework === framework &&
                    'border-foreground bg-foreground text-background hover:bg-foreground',
                )}
              >
                {tw(`frameworks.${framework}`)}
              </button>
            ))}
          </div>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor={field('folder')}>{tw('folder')}</Label>
          <Input
            id={field('folder')}
            className="font-mono text-xs"
            spellCheck={false}
            value={form.folder}
            onChange={(e) => set({ folder: e.target.value })}
            placeholder={tw('folderPlaceholder')}
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor={field('fileName')}>{tw('fileName')}</Label>
          <Input
            id={field('fileName')}
            className="font-mono text-xs"
            spellCheck={false}
            value={form.fileName}
            onChange={(e) => set({ fileName: e.target.value })}
          />
        </div>
        <div className="space-y-1.5 sm:col-span-2">
          <Label htmlFor={field('liveUrl')}>{tw('liveUrl')}</Label>
          <Input
            id={field('liveUrl')}
            inputMode="url"
            className="font-mono text-xs"
            spellCheck={false}
            value={form.liveUrl}
            onChange={(e) => set({ liveUrl: e.target.value })}
          />
        </div>
      </div>
      <p className="text-xs text-muted-foreground">
        {tw('tokens', {
          slug: '{slug}',
          date: '{date}',
          example: date,
          year: '{year}',
          month: '{month}',
        })}
      </p>

      <fieldset className="space-y-2">
        <legend className="text-sm font-medium">{tw('frontMatter')}</legend>
        <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)] items-center gap-x-3 gap-y-2">
          {GITHUB_FIELDS.map((name) => (
            <div key={name} className="contents">
              <Label htmlFor={field(`key-${name}`)} className="font-normal text-muted-foreground">
                {tw(`fields.${name}`)}
              </Label>
              <Input
                id={field(`key-${name}`)}
                className="font-mono text-xs"
                spellCheck={false}
                value={form.keys[name]}
                onChange={(e) => set({ keys: { ...form.keys, [name]: e.target.value } })}
                placeholder={tw('keyPlaceholder')}
              />
            </div>
          ))}
        </div>
        <p className="text-xs text-muted-foreground">{tw('frontMatterHint')}</p>
      </fieldset>

      <div className="space-y-1.5">
        <p className="text-sm font-medium">{tw('preview')}</p>
        <p className="font-mono text-xs text-muted-foreground [overflow-wrap:anywhere]">
          {githubPathOf(form, { slug: SAMPLE_SLUG, date })}
        </p>
        <pre className="whitespace-pre-wrap rounded-md border bg-muted p-3 font-mono text-xs [overflow-wrap:anywhere]">
          {preview}
        </pre>
      </div>

      <div className="flex flex-wrap gap-2">
        <Button type="submit" size="sm" className="h-9 gap-2" disabled={!ready || saving}>
          {saving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
          {saving ? tw('saving') : tw('save')}
        </Button>
        {onCancel && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="h-9"
            disabled={saving}
            onClick={onCancel}
          >
            {t('cancel')}
          </Button>
        )}
      </div>
    </form>
  );
}
