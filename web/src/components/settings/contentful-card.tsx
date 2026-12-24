'use client';

import { useEffect, useState } from 'react';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { AlertTriangle, Boxes, Loader2, Unplug } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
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
  CONTENTFUL_ROLES,
  connectContentful,
  contentfulReady,
  disconnectContentful,
  listContentfulTypes,
  readContentful,
  saveContentfulSettings,
  type ContentfulConnection,
  type ContentfulContentType,
  type ContentfulRole,
} from '@/lib/contentful-client';
import { frictionFlow } from '@/lib/friction-events';
import { useBrandStore } from '@/stores/use-brand-store';
import { useReportIntegration } from './integration-status';

/**
 * Send to CMS → Contentful (#2158; 00699): the active brand's Contentful
 * space. Admins and managers connect it with a personal access token, pick
 * the content type and the fields pages go to, replace the token and
 * disconnect; members see where pages go. Pages go as draft entries,
 * published in Contentful.
 */
export function ContentfulCard() {
  const t = useTranslations('settings.contentful');
  const { activeBrandId, brands } = useBrandStore();
  const { canManage } = useUserRole();
  // A read-only workspace's refusal opens the upgrade dialog, not a toast;
  // while it is read-only, Change token opens it at once. Disconnect stays
  // open: it ends an access, it starts nothing.
  const { guard, openUpgrade } = useUpgradeGate();
  const tActions = useTranslations('readOnly.actions');
  const brand = brands.find((b) => b.id === activeBrandId) ?? null;

  // The connection as read for a brand: another brand's never shows.
  const [read, setRead] = useState<{
    brandId: string;
    configured: boolean;
    connection: ContentfulConnection | null;
    failed: boolean;
  } | null>(null);
  // Replacing the token, for the brand it was asked for.
  const [replacingFor, setReplacingFor] = useState<string | null>(null);
  const replacing = replacingFor !== null && replacingFor === activeBrandId;
  const [disconnecting, setDisconnecting] = useState(false);

  useEffect(() => {
    if (!activeBrandId) return;
    let cancelled = false;
    readContentful(activeBrandId).then((result) => {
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
  const setConnection = (next: ContentfulConnection | null) =>
    setRead((r) => (r && r.brandId === activeBrandId ? { ...r, connection: next } : r));
  const space = connection ? (connection.spaceName ?? connection.spaceId) : '';
  const ready = contentfulReady(connection);

  // Its state for its card on Settings › Integrations, as this card reads it.
  useReportIntegration(
    'contentful',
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
                : !ready
                  ? { state: 'attention', label: t('notReady') }
                  : { state: 'connected', meta: space || null },
  );

  const disconnect = async () => {
    if (!activeBrandId) return;
    setDisconnecting(true);
    const result = await disconnectContentful(activeBrandId);
    setDisconnecting(false);
    if (!result.ok) {
      if (result.code === 'subscription') openUpgrade();
      else toast.error(t(`errors.${result.code}`, { slug: '{slug}' }));
      return;
    }
    setConnection(null);
    setReplacingFor(null);
    // The token works until it's revoked in Contentful.
    toast.success(t('disconnected'));
  };

  return (
    <div className="space-y-4 rounded-lg border bg-card p-4">
      <div className="flex items-start gap-3">
        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-md border bg-muted/50">
          <Boxes className="h-5 w-5 text-muted-foreground" />
        </div>
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <p className="text-sm font-medium">{t('title')}</p>
            {connection?.status === 'connected' && (
              <Badge
                variant="outline"
                className="border-emerald-500/30 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400"
              >
                {t('connected')}
              </Badge>
            )}
            {connection?.status === 'auth_failed' && (
              <Badge
                variant="outline"
                className="border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-400"
              >
                {t('refused')}
              </Badge>
            )}
          </div>
          <p className="text-sm text-muted-foreground">
            {brand ? t('description', { brand: brand.name }) : t('noBrand')}
          </p>
          {connection && (
            <p className="mt-1 text-xs text-muted-foreground [overflow-wrap:anywhere]">
              {t('space', { space, environment: connection.environment })}
            </p>
          )}
          {canManage && connection && (
            <div className="mt-3 flex flex-wrap items-center gap-2">
              {!replacing && current?.configured && connection.status === 'connected' && (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={guard(() => setReplacingFor(activeBrandId), {
                    action: tActions('connectCms'),
                  })}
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
        <p className="text-sm text-muted-foreground">
          {!connection
            ? t('notConnectedMember')
            : connection.status === 'auth_failed'
              ? t('refusedMember')
              : ready
                ? t('pagesGoTo', { type: connection.contentTypeName ?? '', space })
                : t('notReadyMember')}
        </p>
      ) : !connection || connection.status === 'auth_failed' || replacing ? (
        <div className="space-y-3">
          {connection?.status === 'auth_failed' && (
            <div className="flex items-start gap-2 rounded-md border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-300">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{t('refusedNote')}</span>
            </div>
          )}
          <TokenForm
            brandId={activeBrandId}
            // Connecting again, the space as it was.
            initial={connection}
            onCancel={replacing ? () => setReplacingFor(null) : undefined}
            onConnected={(next) => {
              setReplacingFor(null);
              setConnection(next);
            }}
          />
        </div>
      ) : (
        <WhereForm brandId={activeBrandId} connection={connection} onSaved={setConnection} />
      )}
    </div>
  );
}

/** cms_connect: the Connect below, until the CMS is connected. */
const CONNECT = frictionFlow('cms_connect', { target: 'contentful' });

/** As Contentful shows a personal access token. */
const TOKEN = /^CFPAT-[A-Za-z0-9_-]{20,200}$/;

/** The space, its environment and region, and a personal access token: the token goes to the API once. */
function TokenForm({
  brandId,
  initial,
  onConnected,
  onCancel,
}: {
  brandId: string;
  initial: ContentfulConnection | null;
  onConnected: (connection: ContentfulConnection) => void;
  onCancel?: () => void;
}) {
  const t = useTranslations('settings.contentful');
  const { guard, openUpgrade } = useUpgradeGate();
  const tActions = useTranslations('readOnly.actions');
  const [spaceId, setSpaceId] = useState(initial?.spaceId ?? '');
  const [environment, setEnvironment] = useState(initial?.environment ?? 'master');
  const [region, setRegion] = useState<'us' | 'eu'>(initial?.region ?? 'us');
  const [token, setToken] = useState('');
  const [connecting, setConnecting] = useState(false);
  const id = (field: string) => `contentful-${field}-${brandId}`;
  const bare = token.replace(/\s+/g, '');
  const wrongShape = bare !== '' && !TOKEN.test(bare);
  const ready = spaceId.trim() && environment.trim() && bare && !wrongShape;
  const regions = [
    { value: 'us', label: t('regionUs') },
    { value: 'eu', label: t('regionEu') },
  ];

  const connect = async () => {
    setConnecting(true);
    CONNECT.started();
    const result = await connectContentful(brandId, {
      spaceId: spaceId.trim(),
      environment: environment.trim(),
      region,
      token: bare,
    });
    setConnecting(false);
    if (!result.ok) {
      CONNECT.failed(result.code);
      if (result.code === 'subscription') openUpgrade();
      else toast.error(t(`errors.${result.code}`, { slug: '{slug}' }));
      return;
    }
    CONNECT.completed();
    setToken('');
    toast.success(t('connectedToast'));
    onConnected(result.connection);
  };
  const connectSpace = guard(() => void connect(), { action: tActions('connectCms') });

  return (
    <form
      className="space-y-3"
      onSubmit={(e) => {
        e.preventDefault();
        if (ready && !connecting) connectSpace();
      }}
    >
      <div className="grid gap-3 sm:grid-cols-3">
        <div className="min-w-0 space-y-1.5">
          <Label htmlFor={id('space')}>{t('spaceLabel')}</Label>
          <Input
            id={id('space')}
            autoComplete="off"
            spellCheck={false}
            value={spaceId}
            onChange={(e) => setSpaceId(e.target.value)}
            placeholder={t('spacePlaceholder')}
          />
        </div>
        <div className="min-w-0 space-y-1.5">
          <Label htmlFor={id('environment')}>{t('environmentLabel')}</Label>
          <Input
            id={id('environment')}
            autoComplete="off"
            spellCheck={false}
            value={environment}
            onChange={(e) => setEnvironment(e.target.value)}
          />
        </div>
        <div className="min-w-0 space-y-1.5">
          <Label htmlFor={id('region')}>{t('regionLabel')}</Label>
          <Select
            items={regions}
            value={region}
            onValueChange={(v) => setRegion(v === 'eu' ? 'eu' : 'us')}
          >
            <SelectTrigger id={id('region')} className="h-9 w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {regions.map((item) => (
                <SelectItem key={item.value} value={item.value}>
                  {item.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="min-w-0 space-y-1.5 sm:col-span-3">
          <Label htmlFor={id('token')}>{t('tokenLabel')}</Label>
          <Input
            id={id('token')}
            aria-describedby={id('hint')}
            aria-invalid={wrongShape || undefined}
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
      <p id={id('hint')} className="text-xs text-muted-foreground">
        {t('tokenHint')}
      </p>
      {wrongShape && (
        <p className="text-xs text-amber-700 dark:text-amber-400">{t('tokenShape')}</p>
      )}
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

/** The field types each part of a page takes. */
const ROLE_TYPES: Record<ContentfulRole, readonly string[]> = {
  title: ['Symbol', 'Text'],
  body: ['RichText', 'Text'],
  slug: ['Symbol', 'Text'],
  excerpt: ['Symbol', 'Text'],
  metaTitle: ['Symbol', 'Text'],
  metaDescription: ['Symbol', 'Text'],
};
/** The parts every page needs a field for. */
const REQUIRED: readonly ContentfulRole[] = ['title', 'body'];
/** A Select's "none". */
const NONE = '__none';

/** The field of a content type each part of a page goes to, by its id, when it has one. */
function guessFields(type: ContentfulContentType | undefined): Record<ContentfulRole, string> {
  const guess = (role: ContentfulRole, names: string[]) =>
    type?.fields.find(
      (f) => ROLE_TYPES[role].includes(f.type) && names.includes(f.id.toLowerCase()),
    )?.id ?? '';
  return {
    title: guess('title', ['title', 'name', 'headline']),
    body: guess('body', ['body', 'content', 'text']),
    slug: guess('slug', ['slug']),
    excerpt: guess('excerpt', ['excerpt', 'summary', 'description']),
    metaTitle: guess('metaTitle', ['metatitle', 'seotitle']),
    metaDescription: guess('metaDescription', ['metadescription', 'seodescription']),
  };
}

/** Where pages go: the content type, the field each part of a page goes to, and the live address. */
function WhereForm({
  brandId,
  connection,
  onSaved,
}: {
  brandId: string;
  connection: ContentfulConnection;
  onSaved: (connection: ContentfulConnection) => void;
}) {
  const t = useTranslations('settings.contentful');
  const { guard, openUpgrade } = useUpgradeGate();
  const tActions = useTranslations('readOnly.actions');
  const [types, setTypes] = useState<ContentfulContentType[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [typeId, setTypeId] = useState(connection.contentTypeId ?? '');
  const [fields, setFields] = useState<Record<ContentfulRole, string>>(connection.fields);
  const [liveUrl, setLiveUrl] = useState(connection.liveUrl ?? '');
  const [saving, setSaving] = useState(false);
  const id = (field: string) => `contentful-${field}-${brandId}`;

  useEffect(() => {
    let cancelled = false;
    listContentfulTypes(brandId).then((result) => {
      if (cancelled) return;
      if (result.ok) setTypes(result.contentTypes);
      else setFailed(true);
    });
    return () => {
      cancelled = true;
    };
  }, [brandId]);

  const type = types?.find((ct) => ct.id === typeId) ?? null;
  const optionsFor = (role: ContentfulRole) =>
    (type?.fields ?? []).filter((f) => ROLE_TYPES[role].includes(f.type));
  const picked = Object.values(fields).filter(Boolean);
  const twice = new Set(picked).size !== picked.length;
  const canSave =
    Boolean(type) && REQUIRED.every((role) => fields[role]) && liveUrl.includes('{slug}') && !twice;

  const save = async () => {
    setSaving(true);
    const result = await saveContentfulSettings(brandId, {
      contentTypeId: typeId,
      fields,
      liveUrl: liveUrl.trim(),
    });
    setSaving(false);
    if (!result.ok) {
      if (result.code === 'subscription') openUpgrade();
      else toast.error(t(`errors.${result.code}`, { slug: '{slug}' }));
      return;
    }
    toast.success(t('savedToast'));
    onSaved(result.connection);
  };
  const saveWhere = guard(() => void save(), { action: tActions('connectCms') });

  if (failed) return <p className="text-sm text-muted-foreground">{t('typesFailed')}</p>;
  if (!types) return <Skeleton className="h-24 w-full" />;
  if (!types.length) return <p className="text-sm text-muted-foreground">{t('noTypes')}</p>;

  const typeItems = types.map((ct) => ({ value: ct.id, label: ct.name || ct.id }));
  return (
    <div className="space-y-3">
      <p className="text-sm font-medium">{t('whereTitle')}</p>
      <div className="space-y-1.5">
        <Label htmlFor={id('type')}>{t('typeLabel')}</Label>
        <Select
          items={typeItems}
          value={typeId || null}
          onValueChange={(v) => {
            if (!v) return;
            setTypeId(v);
            setFields(guessFields(types.find((c) => c.id === v)));
          }}
        >
          <SelectTrigger id={id('type')} className="h-9 w-full sm:w-72">
            <SelectValue placeholder={t('typePlaceholder')} />
          </SelectTrigger>
          <SelectContent>
            {typeItems.map((item) => (
              <SelectItem key={item.value} value={item.value}>
                {item.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      {type && (
        <div className="grid gap-3 sm:grid-cols-2">
          {CONTENTFUL_ROLES.map((role) => {
            const required = REQUIRED.includes(role);
            const items = [
              ...(required ? [] : [{ value: NONE, label: t('none') }]),
              ...optionsFor(role).map((f) => ({
                value: f.id,
                label: t('fieldOption', { name: f.name, type: t(`types.${f.type}`) }),
              })),
            ];
            return (
              <div key={role} className="min-w-0 space-y-1.5">
                <Label htmlFor={id(role)}>{t(`roles.${role}`)}</Label>
                <Select
                  items={items}
                  value={fields[role] || (required ? null : NONE)}
                  onValueChange={(v) =>
                    setFields((f) => ({ ...f, [role]: !v || v === NONE ? '' : v }))
                  }
                >
                  <SelectTrigger id={id(role)} className="h-9 w-full">
                    <SelectValue placeholder={t('fieldPlaceholder')} />
                  </SelectTrigger>
                  <SelectContent>
                    {items.map((item) => (
                      <SelectItem key={item.value} value={item.value}>
                        {item.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            );
          })}
        </div>
      )}
      {twice && <p className="text-xs text-amber-700 dark:text-amber-400">{t('pickedTwice')}</p>}
      <div className="space-y-1.5">
        <Label htmlFor={id('live')}>{t('liveLabel')}</Label>
        <Input
          id={id('live')}
          inputMode="url"
          spellCheck={false}
          value={liveUrl}
          onChange={(e) => setLiveUrl(e.target.value)}
          placeholder={t('livePlaceholder', { slug: '{slug}' })}
          aria-describedby={id('live-hint')}
        />
        <p id={id('live-hint')} className="text-xs text-muted-foreground">
          {t('liveHint', { slug: '{slug}' })}
        </p>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <Button size="sm" className="h-9 gap-2" disabled={!canSave || saving} onClick={saveWhere}>
          {saving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
          {t('save')}
        </Button>
        <p className="min-w-0 text-xs text-muted-foreground">
          {contentfulReady(connection)
            ? t('pagesGoTo', {
                type: connection.contentTypeName ?? '',
                space: connection.spaceName ?? connection.spaceId,
              })
            : t('notReadyNote')}
        </p>
      </div>
    </div>
  );
}
