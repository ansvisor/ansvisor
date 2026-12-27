'use client';

import { useEffect, useState } from 'react';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { AlertTriangle, Loader2, Boxes, Unplug } from 'lucide-react';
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
import { frictionFlow } from '@/lib/friction-events';
import {
  DIRECTUS_ROLES,
  connectDirectus,
  directusReady,
  disconnectDirectus,
  listDirectusCollections,
  readDirectus,
  saveDirectusSettings,
  type DirectusCollection,
  type DirectusConnection,
  type DirectusFieldType,
  type DirectusRole,
} from '@/lib/directus-client';
import { useBrandStore } from '@/stores/use-brand-store';
import { useReportIntegration } from './integration-status';

/**
 * Send to CMS → Directus (#2163; 00736): the active brand's Directus
 * project. Admins and managers connect it with a static token, pick the
 * collection and the fields pages go to and which status is a draft,
 * replace the token and disconnect; members see where pages go. Pages go as
 * draft items, published in Directus; a collection without a status
 * dropdown can't be picked, since nothing would keep a page from going live.
 */
export function DirectusCard() {
  const t = useTranslations('settings.directus');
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
    connection: DirectusConnection | null;
    failed: boolean;
  } | null>(null);
  // Replacing the token, for the brand it was asked for.
  const [replacingFor, setReplacingFor] = useState<string | null>(null);
  const replacing = replacingFor !== null && replacingFor === activeBrandId;
  const [disconnecting, setDisconnecting] = useState(false);

  useEffect(() => {
    if (!activeBrandId) return;
    let cancelled = false;
    readDirectus(activeBrandId).then((result) => {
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
  const setConnection = (next: DirectusConnection | null) =>
    setRead((r) => (r && r.brandId === activeBrandId ? { ...r, connection: next } : r));
  const site = connection ? (connection.siteName ?? connection.siteUrl) : '';
  const ready = directusReady(connection);

  // Its state for its card on Settings › Integrations, as this card reads it.
  useReportIntegration(
    'directus',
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
                  : { state: 'connected', meta: site || null },
  );

  const disconnect = async () => {
    if (!activeBrandId) return;
    setDisconnecting(true);
    const result = await disconnectDirectus(activeBrandId);
    setDisconnecting(false);
    if (!result.ok) {
      if (result.code === 'subscription') openUpgrade();
      else toast.error(t(`errors.${result.code}`, { slug: '{slug}' }));
      return;
    }
    setConnection(null);
    setReplacingFor(null);
    // The token works until it's revoked in Directus.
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
              {t('site', { site: connection.siteUrl })}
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
                ? t('pagesGoTo', { collection: connection.collectionId ?? '', site })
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
            // Connecting again, the site as it was.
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
const CONNECT = frictionFlow('cms_connect', { target: 'directus' });

/** What every static token Directus makes is made of. */
const TOKEN = /^[A-Za-z0-9._~+/=-]{16,1024}$/;

/** The site's address and a static token: the token goes to the API once. */
function TokenForm({
  brandId,
  initial,
  onConnected,
  onCancel,
}: {
  brandId: string;
  initial: DirectusConnection | null;
  onConnected: (connection: DirectusConnection) => void;
  onCancel?: () => void;
}) {
  const t = useTranslations('settings.directus');
  const { guard, openUpgrade } = useUpgradeGate();
  const tActions = useTranslations('readOnly.actions');
  const [siteUrl, setSiteUrl] = useState(initial?.siteUrl ?? '');
  const [token, setToken] = useState('');
  const [connecting, setConnecting] = useState(false);
  const id = (field: string) => `directus-${field}-${brandId}`;
  const bare = token.replace(/\s+/g, '');
  const wrongShape = bare !== '' && !TOKEN.test(bare);
  const ready = siteUrl.trim() && bare && !wrongShape;

  const connect = async () => {
    setConnecting(true);
    CONNECT.started();
    const result = await connectDirectus(brandId, { siteUrl: siteUrl.trim(), token: bare });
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
  const connectSite = guard(() => void connect(), { action: tActions('connectCms') });

  return (
    <form
      className="space-y-3"
      onSubmit={(e) => {
        e.preventDefault();
        if (ready && !connecting) connectSite();
      }}
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="min-w-0 space-y-1.5">
          <Label htmlFor={id('site')}>{t('siteLabel')}</Label>
          <Input
            id={id('site')}
            inputMode="url"
            autoComplete="off"
            spellCheck={false}
            value={siteUrl}
            onChange={(e) => setSiteUrl(e.target.value)}
            placeholder={t('sitePlaceholder')}
          />
        </div>
        <div className="min-w-0 space-y-1.5">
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

/** The field types each part of a page takes, as the API checks them. */
const TEXT: readonly DirectusFieldType[] = ['string', 'text'];
const ROLE_TYPES: Record<DirectusRole, readonly DirectusFieldType[]> = {
  title: TEXT,
  body: ['html', 'markdown', 'text'],
  slug: TEXT,
  excerpt: TEXT,
  metaTitle: TEXT,
  metaDescription: TEXT,
  jsonLd: ['json', 'text'],
};
/** The parts every page needs a field for. */
const REQUIRED: readonly DirectusRole[] = ['title', 'body'];
/** A Select's "none". */
const NONE = '__none';

/** The field of a collection each part of a page goes to, by its name, when it has one. */
function guessFields(collection: DirectusCollection): Record<DirectusRole, string> {
  const guess = (role: DirectusRole, names: string[]) =>
    collection.fields.find(
      (f) =>
        ROLE_TYPES[role].includes(f.type) &&
        names.includes(f.id.toLowerCase().replace(/[_-]/g, '')),
    )?.id ?? '';
  return {
    title: guess('title', ['title', 'name', 'headline']),
    body: guess('body', ['body', 'content', 'text']),
    slug: guess('slug', ['slug']),
    excerpt: guess('excerpt', ['excerpt', 'summary', 'description']),
    metaTitle: guess('metaTitle', ['metatitle', 'seotitle']),
    metaDescription: guess('metaDescription', ['metadescription', 'seodescription']),
    jsonLd: guess('jsonLd', ['jsonld', 'structureddata', 'schema']),
  };
}

/** A status field as picked so far. */
type StatusPick = { field: string; draft: string; published: string };

/** A status field's draft and published values, by their names; empty when it has none so named. */
function guessValues(status: { id: string; values: string[] } | undefined): StatusPick {
  const named = (names: string[]) =>
    status?.values.find((value) => names.includes(value.toLowerCase())) ?? '';
  return {
    field: status?.id ?? '',
    draft: named(['draft']),
    published: named(['published', 'live']),
  };
}

/** The collection's status field, when one is named so; never a guess at another dropdown. */
const guessStatus = (collection: DirectusCollection): StatusPick =>
  guessValues(collection.statuses.find((s) => s.id.toLowerCase() === 'status'));

/**
 * Where pages go: the collection, the field each part of a page goes to,
 * what makes an item a draft, and the live address.
 */
function WhereForm({
  brandId,
  connection,
  onSaved,
}: {
  brandId: string;
  connection: DirectusConnection;
  onSaved: (connection: DirectusConnection) => void;
}) {
  const t = useTranslations('settings.directus');
  const { guard, openUpgrade } = useUpgradeGate();
  const tActions = useTranslations('readOnly.actions');
  const [collections, setCollections] = useState<DirectusCollection[] | null>(null);
  // The collections couldn't be read: the token isn't allowed to, or something else.
  const [failed, setFailed] = useState<'no_access' | 'failed' | null>(null);
  const [collection, setCollection] = useState<DirectusCollection | null>(null);
  const [fields, setFields] = useState<Record<DirectusRole, string>>(connection.fields);
  const [status, setStatus] = useState<StatusPick>(
    connection.draftStatus ?? guessValues(undefined),
  );
  const [liveUrl, setLiveUrl] = useState(connection.liveUrl ?? '');
  const [saving, setSaving] = useState(false);
  const id = (field: string) => `directus-${field}-${brandId}`;

  useEffect(() => {
    let cancelled = false;
    void listDirectusCollections(brandId).then((result) => {
      if (cancelled) return;
      if (!result.ok) {
        // A token that can't list them says what to turn on in Directus.
        setFailed(result.code === 'no_access' ? 'no_access' : 'failed');
        return;
      }
      setCollection(result.collections.find((c) => c.id === connection.collectionId) ?? null);
      setCollections(result.collections);
    });
    return () => {
      cancelled = true;
    };
  }, [brandId, connection.collectionId]);

  const noStatus = Boolean(collection && !collection.statuses.length);
  const picked = Object.values(fields).filter(Boolean);
  const twice = new Set(picked).size !== picked.length;
  const statusField = collection?.statuses.find((s) => s.id === status.field);
  const sameStatus = Boolean(status.draft && status.draft === status.published);
  const canSave =
    Boolean(collection) &&
    REQUIRED.every((role) => fields[role]) &&
    Boolean(statusField?.values.includes(status.draft)) &&
    Boolean(statusField?.values.includes(status.published)) &&
    !sameStatus &&
    liveUrl.includes('{slug}') &&
    !twice;

  const choose = (next: DirectusCollection) => {
    setCollection(next);
    // What was saved for this collection stays; another's is guessed.
    const saved = next.id === connection.collectionId;
    setFields(saved ? connection.fields : guessFields(next));
    setStatus((saved && connection.draftStatus) || guessStatus(next));
  };
  const save = async () => {
    if (!collection) return;
    setSaving(true);
    const result = await saveDirectusSettings(brandId, {
      collectionId: collection.id,
      fields,
      status,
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

  if (failed) {
    return (
      <p className="text-sm text-muted-foreground">
        {failed === 'no_access' ? t('errors.no_access') : t('collectionsFailed')}
      </p>
    );
  }
  if (!collections) return <Skeleton className="h-24 w-full" />;
  if (!collections.length) {
    return <p className="text-sm text-muted-foreground">{t('noCollections')}</p>;
  }

  const valueItems = (statusField?.values ?? []).map((value) => ({ value, label: value }));
  return (
    <div className="space-y-3">
      <p className="text-sm font-medium">{t('whereTitle')}</p>
      <Pick
        id={id('collection')}
        label={t('collectionLabel')}
        placeholder={t('collectionPlaceholder')}
        items={collections.map((c) => ({ value: c.id, label: c.id }))}
        value={collection?.id ?? null}
        onChange={(v) => {
          const next = collections.find((c) => c.id === v);
          if (next) choose(next);
        }}
        className="sm:w-72"
      />
      {noStatus && (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-md border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-300"
        >
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{t('errors.no_status')}</span>
        </div>
      )}
      {collection && !noStatus && (
        <>
          <div className="grid gap-3 sm:grid-cols-2">
            {DIRECTUS_ROLES.map((role) => {
              const required = REQUIRED.includes(role);
              return (
                <Pick
                  key={role}
                  id={id(role)}
                  label={t(`roles.${role}`)}
                  placeholder={t('fieldPlaceholder')}
                  items={[
                    ...(required ? [] : [{ value: NONE, label: t('none') }]),
                    ...collection.fields
                      .filter((f) => ROLE_TYPES[role].includes(f.type))
                      .map((f) => ({
                        value: f.id,
                        label: t('fieldOption', { name: f.id, type: t(`types.${f.type}`) }),
                      })),
                  ]}
                  value={fields[role] || (required ? null : NONE)}
                  onChange={(v) => setFields((f) => ({ ...f, [role]: v === NONE ? '' : v }))}
                />
              );
            })}
          </div>
          {twice && (
            <p className="text-xs text-amber-700 dark:text-amber-400">{t('pickedTwice')}</p>
          )}
          <div className="space-y-1.5">
            <div className="grid gap-3 sm:grid-cols-3">
              <Pick
                id={id('status')}
                label={t('statusLabel')}
                placeholder={t('fieldPlaceholder')}
                items={collection.statuses.map((s) => ({ value: s.id, label: s.id }))}
                value={statusField?.id ?? null}
                onChange={(v) =>
                  setStatus(guessValues(collection.statuses.find((s) => s.id === v)))
                }
              />
              <Pick
                id={id('draft')}
                label={t('draftLabel')}
                placeholder={t('valuePlaceholder')}
                items={valueItems}
                value={status.draft || null}
                onChange={(draft) => setStatus((s) => ({ ...s, draft }))}
              />
              <Pick
                id={id('published')}
                label={t('publishedLabel')}
                placeholder={t('valuePlaceholder')}
                items={valueItems}
                value={status.published || null}
                onChange={(published) => setStatus((s) => ({ ...s, published }))}
              />
            </div>
            <p className="text-xs text-muted-foreground">{t('statusHint')}</p>
            {sameStatus && (
              <p className="text-xs text-amber-700 dark:text-amber-400">{t('sameStatus')}</p>
            )}
          </div>
        </>
      )}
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
          {directusReady(connection)
            ? t('pagesGoTo', {
                collection: connection.collectionId ?? '',
                site: connection.siteName ?? connection.siteUrl,
              })
            : t('notReadyNote')}
        </p>
      </div>
    </div>
  );
}

/** A labelled Select. */
function Pick({
  id,
  label,
  placeholder,
  items,
  value,
  onChange,
  className = '',
}: {
  id: string;
  label: string;
  placeholder: string;
  items: { value: string; label: string }[];
  value: string | null;
  onChange: (value: string) => void;
  className?: string;
}) {
  return (
    <div className="min-w-0 space-y-1.5">
      <Label htmlFor={id}>{label}</Label>
      <Select items={items} value={value} onValueChange={(v) => v && onChange(v)}>
        <SelectTrigger id={id} className={`h-9 w-full ${className}`}>
          <SelectValue placeholder={placeholder} />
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
}
