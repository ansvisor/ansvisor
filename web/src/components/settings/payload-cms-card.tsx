'use client';

import { useEffect, useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { AlertTriangle, Layers, Loader2, Unplug } from 'lucide-react';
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
  PAYLOAD_CMS_ROLES,
  connectPayloadCms,
  disconnectPayloadCms,
  listPayloadCmsCollections,
  payloadCmsReady,
  readPayloadCms,
  readPayloadCmsCollection,
  savePayloadCmsSettings,
  type PayloadCmsCollection,
  type PayloadCmsConnection,
  type PayloadCmsError,
  type PayloadCmsFieldType,
  type PayloadCmsRole,
} from '@/lib/payload-cms-client';
import { useBrandStore } from '@/stores/use-brand-store';
import { useReportIntegration } from './integration-status';

/**
 * Send to CMS → Payload (#2162; 00737): the active brand's Payload site.
 * Admins and managers connect it with a user's API key, pick the collection
 * and the fields pages go to, replace the key and disconnect; members see
 * where pages go. Payload has no list of a collection's fields: those found
 * are offered, and the person types the name of any other. Pages go as draft
 * documents, published in Payload; a collection with drafts off can't be
 * picked.
 */
export function PayloadCmsCard() {
  const t = useTranslations('settings.payload');
  const { activeBrandId, brands } = useBrandStore();
  const { canManage } = useUserRole();
  // A read-only workspace's refusal opens the upgrade dialog, not a toast;
  // while it is read-only, Change key opens it at once. Disconnect stays
  // open: it ends an access, it starts nothing.
  const { guard, openUpgrade } = useUpgradeGate();
  const tActions = useTranslations('readOnly.actions');
  const brand = brands.find((b) => b.id === activeBrandId) ?? null;

  // The connection as read for a brand: another brand's never shows.
  const [read, setRead] = useState<{
    brandId: string;
    configured: boolean;
    connection: PayloadCmsConnection | null;
    failed: boolean;
  } | null>(null);
  // Replacing the key, for the brand it was asked for.
  const [replacingFor, setReplacingFor] = useState<string | null>(null);
  const replacing = replacingFor !== null && replacingFor === activeBrandId;
  const [disconnecting, setDisconnecting] = useState(false);

  useEffect(() => {
    if (!activeBrandId) return;
    let cancelled = false;
    readPayloadCms(activeBrandId).then((result) => {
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
  const setConnection = (next: PayloadCmsConnection | null) =>
    setRead((r) => (r && r.brandId === activeBrandId ? { ...r, connection: next } : r));
  const site = connection ? (connection.siteName ?? connection.siteUrl) : '';
  const ready = payloadCmsReady(connection);

  // Its state for its card on Settings › Integrations, as this card reads it.
  useReportIntegration(
    'payload',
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
    const result = await disconnectPayloadCms(activeBrandId);
    setDisconnecting(false);
    if (!result.ok) {
      if (result.code === 'subscription') openUpgrade();
      else toast.error(t(`errors.${result.code}`, { slug: '{slug}' }));
      return;
    }
    setConnection(null);
    setReplacingFor(null);
    // The key works until it's changed in Payload.
    toast.success(t('disconnected'));
  };

  return (
    <div className="space-y-4 rounded-lg border bg-card p-4">
      <div className="flex items-start gap-3">
        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-md border bg-muted/50">
          <Layers className="h-5 w-5 text-muted-foreground" />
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
                ? t('pagesGoTo', { type: connection.collectionId ?? '', site })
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
          <KeyForm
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
const CONNECT = frictionFlow('cms_connect', { target: 'payload_cms' });

/** What a user's API key can be made of: Payload makes a UUID, and a person can type their own. */
const KEY = /^[\x21-\x7e]{16,512}$/;
/** The users collection a Payload site starts with. */
const USERS = 'users';

const NOTE =
  'flex items-start gap-2 rounded-md border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-300';

/** The site's address and a user's API key: the key goes to the API once. */
function KeyForm({
  brandId,
  initial,
  onConnected,
  onCancel,
}: {
  brandId: string;
  initial: PayloadCmsConnection | null;
  onConnected: (connection: PayloadCmsConnection) => void;
  onCancel?: () => void;
}) {
  const t = useTranslations('settings.payload');
  const { guard, openUpgrade } = useUpgradeGate();
  const tActions = useTranslations('readOnly.actions');
  const [siteUrl, setSiteUrl] = useState(initial?.siteUrl ?? '');
  const [users, setUsers] = useState(initial?.usersSlug ?? USERS);
  const [key, setKey] = useState('');
  const [connecting, setConnecting] = useState(false);
  const id = (field: string) => `payload-${field}-${brandId}`;
  const bare = key.replace(/\s+/g, '');
  const wrongShape = bare !== '' && !KEY.test(bare);
  const ready = siteUrl.trim() && bare && !wrongShape;

  const connect = async () => {
    setConnecting(true);
    CONNECT.started();
    const result = await connectPayloadCms(brandId, {
      siteUrl: siteUrl.trim(),
      usersSlug: users.trim() || USERS,
      key: bare,
    });
    setConnecting(false);
    if (!result.ok) {
      CONNECT.failed(result.code);
      if (result.code === 'subscription') openUpgrade();
      else toast.error(t(`errors.${result.code}`, { slug: '{slug}' }));
      return;
    }
    CONNECT.completed();
    setKey('');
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
          <Label htmlFor={id('key')}>{t('keyLabel')}</Label>
          <Input
            id={id('key')}
            aria-describedby={id('hint')}
            aria-invalid={wrongShape || undefined}
            type="password"
            // Not a sign-in to Ansvisor: no saved password is offered here.
            autoComplete="new-password"
            spellCheck={false}
            value={key}
            onChange={(e) => setKey(e.target.value)}
          />
        </div>
      </div>
      <p id={id('hint')} className="text-xs text-muted-foreground">
        {t('keyHint')}
      </p>
      {wrongShape && <p className="text-xs text-amber-700 dark:text-amber-400">{t('keyShape')}</p>}
      <div className="space-y-1.5">
        <Label htmlFor={id('users')}>{t('usersLabel')}</Label>
        <Input
          id={id('users')}
          autoComplete="off"
          spellCheck={false}
          className="sm:max-w-72"
          value={users}
          onChange={(e) => setUsers(e.target.value)}
          placeholder={USERS}
          aria-describedby={id('users-hint')}
        />
        <p id={id('users-hint')} className="text-xs text-muted-foreground">
          {t('usersHint')}
        </p>
      </div>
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
const TEXT: readonly PayloadCmsFieldType[] = ['text'];
const ROLE_TYPES: Record<PayloadCmsRole, readonly PayloadCmsFieldType[]> = {
  title: TEXT,
  body: ['richtext', 'text', 'unknown'],
  slug: TEXT,
  excerpt: TEXT,
  metaTitle: TEXT,
  metaDescription: TEXT,
  jsonLd: ['json', 'text', 'unknown'],
};
/** The parts every page needs a field for. */
const REQUIRED: readonly PayloadCmsRole[] = ['title', 'body'];
/** A Select's "none". */
const NONE = '__none';

const takes = (role: PayloadCmsRole, field: PayloadCmsCollection['fields'][number]) =>
  ROLE_TYPES[role].includes(field.type);

/** The field of a collection each part of a page goes to, by its name, when it has one. */
function guessFields(collection: PayloadCmsCollection): Record<PayloadCmsRole, string> {
  // In the order of the names: the SEO plugin's meta.title before a seoTitle beside it.
  const guess = (role: PayloadCmsRole, names: string[]) =>
    names
      .map((name) => collection.fields.find((f) => takes(role, f) && f.id.toLowerCase() === name))
      .find(Boolean)?.id ?? '';
  return {
    title: guess('title', ['title', 'name', 'headline', 'heading']),
    body: guess('body', ['content', 'body', 'richtext', 'text']),
    slug: guess('slug', ['slug']),
    excerpt: guess('excerpt', ['excerpt', 'summary', 'description']),
    metaTitle: guess('metaTitle', ['meta.title', 'seo.title', 'metatitle', 'seotitle']),
    metaDescription: guess('metaDescription', [
      'meta.description',
      'seo.description',
      'metadescription',
      'seodescription',
    ]),
    jsonLd: guess('jsonLd', ['jsonld', 'structureddata', 'schema']),
  };
}

/**
 * A collection by its slug, and the field each part of a page goes to: those
 * saved for it, else guessed. A saved field gone since is a problem to show,
 * with the collection's other fields still there to pick from.
 */
async function lookUp(
  brandId: string,
  slug: string,
  connection: PayloadCmsConnection,
): Promise<{
  collection: PayloadCmsCollection | null;
  problem: PayloadCmsError | null;
  names: string[];
  fields: Record<PayloadCmsRole, string>;
}> {
  const { fields } = connection;
  const names =
    slug === connection.collectionId ? [...new Set(Object.values(fields).filter(Boolean))] : [];
  const first = await readPayloadCmsCollection(brandId, slug, names);
  if (first.ok) {
    const { collection } = first;
    return {
      collection,
      problem: null,
      names,
      fields: names.length ? fields : guessFields(collection),
    };
  }
  const again =
    names.length && (first.code === 'no_field' || first.code === 'old_editor')
      ? await readPayloadCmsCollection(brandId, slug)
      : first;
  if (!again.ok) return { collection: null, problem: again.code, names: [], fields };
  const { collection } = again;
  const left = { ...fields };
  for (const role of PAYLOAD_CMS_ROLES) {
    if (!collection.fields.some((f) => f.id === left[role])) left[role] = '';
  }
  return { collection, problem: first.code, names: [], fields: left };
}

/** Where pages go: the collection, the field each part of a page goes to, and the live address. */
function WhereForm({
  brandId,
  connection,
  onSaved,
}: {
  brandId: string;
  connection: PayloadCmsConnection;
  onSaved: (connection: PayloadCmsConnection) => void;
}) {
  const t = useTranslations('settings.payload');
  const { guard, openUpgrade } = useUpgradeGate();
  const tActions = useTranslations('readOnly.actions');
  // The collections the key's user may add to; 'unlisted' when Payload doesn't say.
  const [collections, setCollections] = useState<string[] | 'unlisted' | null>(null);
  const [failed, setFailed] = useState(false);
  // The slug picked or typed, and its collection once checked.
  const [slug, setSlug] = useState(connection.collectionId ?? '');
  const [collection, setCollection] = useState<PayloadCmsCollection | null>(null);
  // Why it can't be used: it stays under it, the person has to change something in Payload.
  const [problem, setProblem] = useState<PayloadCmsError | null>(null);
  const [checking, setChecking] = useState(false);
  // The names the person typed, asked for again with each one added.
  const [names, setNames] = useState<string[]>([]);
  const [name, setName] = useState('');
  const [adding, setAdding] = useState(false);
  const [fields, setFields] = useState<Record<PayloadCmsRole, string>>(connection.fields);
  const [liveUrl, setLiveUrl] = useState(connection.liveUrl ?? '');
  const [saving, setSaving] = useState(false);
  // The last collection asked for: an older answer is dropped.
  const asked = useRef(0);
  const id = (field: string) => `payload-${field}-${brandId}`;

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const [list, found] = await Promise.all([
        listPayloadCmsCollections(brandId),
        connection.collectionId
          ? lookUp(brandId, connection.collectionId, connection)
          : Promise.resolve(null),
      ]);
      if (cancelled) return;
      if (!list.ok) return setFailed(true);
      if (found) {
        setProblem(found.problem);
        setCollection(found.collection);
        if (found.collection) {
          setNames(found.names);
          setFields(found.fields);
        }
      }
      setCollections(list.collections ? list.collections.map((c) => c.id) : 'unlisted');
    })();
    return () => {
      cancelled = true;
    };
  }, [brandId, connection]);

  const listed = Array.isArray(collections) ? collections : null;
  const picked = Object.values(fields).filter(Boolean);
  const twice = new Set(picked).size !== picked.length;
  const canSave =
    Boolean(collection) &&
    !checking &&
    REQUIRED.every((role) => fields[role]) &&
    liveUrl.includes('{slug}') &&
    !twice;

  const check = async (next: string) => {
    const turn = ++asked.current;
    setCollection(null);
    setProblem(null);
    setNames([]);
    setName('');
    setChecking(true);
    const found = await lookUp(brandId, next, connection);
    if (turn !== asked.current) return;
    setChecking(false);
    if (found.problem === 'subscription') openUpgrade();
    else setProblem(found.problem);
    if (!found.collection) return;
    setNames(found.names);
    setCollection(found.collection);
    setFields(found.fields);
  };
  const add = async () => {
    if (!collection) return;
    const typed = name.trim();
    const turn = asked.current;
    setAdding(true);
    const next = [...new Set([...names, typed])];
    const result = await readPayloadCmsCollection(brandId, collection.id, next);
    setAdding(false);
    if (turn !== asked.current) return;
    if (!result.ok) {
      if (result.code === 'subscription') openUpgrade();
      else toast.error(t(`errors.${result.code}`, { slug: '{slug}' }));
      return;
    }
    setNames(next);
    setName('');
    setCollection(result.collection);
    toast.success(t('fieldAdded', { name: typed }));
  };
  const save = async () => {
    if (!collection) return;
    setSaving(true);
    const result = await savePayloadCmsSettings(brandId, {
      collectionId: collection.id,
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
    setProblem(null);
    onSaved(result.connection);
  };
  const saveWhere = guard(() => void save(), { action: tActions('connectCms') });

  if (failed) return <p className="text-sm text-muted-foreground">{t('collectionsFailed')}</p>;
  if (!collections) return <Skeleton className="h-24 w-full" />;
  if (listed && !listed.length) {
    return <p className="text-sm text-muted-foreground">{t('noCollections')}</p>;
  }

  const items = (listed ?? []).map((value) => ({ value, label: value }));
  return (
    <div className="space-y-3">
      <p className="text-sm font-medium">{t('whereTitle')}</p>
      {listed ? (
        <div className="space-y-1.5">
          <Label htmlFor={id('collection')}>{t('collectionLabel')}</Label>
          <div className="flex items-center gap-2">
            <Select
              items={items}
              value={listed.includes(slug) ? slug : null}
              onValueChange={(v) => {
                if (!v) return;
                setSlug(v);
                void check(v);
              }}
            >
              <SelectTrigger id={id('collection')} className="h-9 w-full sm:w-72">
                <SelectValue placeholder={t('collectionPlaceholder')} />
              </SelectTrigger>
              <SelectContent>
                {items.map((item) => (
                  <SelectItem key={item.value} value={item.value}>
                    {item.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {checking && (
              <Loader2 className="h-4 w-4 shrink-0 animate-spin text-muted-foreground" />
            )}
          </div>
        </div>
      ) : (
        <form
          className="space-y-1.5"
          onSubmit={(e) => {
            e.preventDefault();
            if (slug.trim() && !checking) void check(slug.trim());
          }}
        >
          <Label htmlFor={id('slug-of')}>{t('slugLabel')}</Label>
          <div className="flex flex-wrap gap-2">
            <Input
              id={id('slug-of')}
              autoComplete="off"
              spellCheck={false}
              className="min-w-0 flex-1 sm:max-w-72"
              value={slug}
              onChange={(e) => {
                asked.current += 1;
                setChecking(false);
                setSlug(e.target.value);
                setCollection(null);
                setProblem(null);
              }}
              placeholder="posts"
              aria-describedby={id('slug-hint')}
            />
            <Button
              type="submit"
              size="sm"
              variant="outline"
              className="h-9 gap-2"
              disabled={!slug.trim() || checking}
            >
              {checking && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              {t('check')}
            </Button>
          </div>
          <p id={id('slug-hint')} className="text-xs text-muted-foreground">
            {t('slugHint')}
          </p>
        </form>
      )}
      {problem && problem !== 'subscription' && (
        <div role="alert" className={NOTE}>
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <span className="min-w-0">{t(`errors.${problem}`, { slug: '{slug}' })}</span>
        </div>
      )}
      {collection && (
        <>
          <div className="grid gap-3 sm:grid-cols-2">
            {PAYLOAD_CMS_ROLES.map((role) => {
              const required = REQUIRED.includes(role);
              const options = [
                ...(required ? [] : [{ value: NONE, label: t('none') }]),
                ...collection.fields
                  .filter((f) => takes(role, f))
                  .map((f) => ({
                    value: f.id,
                    label: t('fieldOption', { name: f.id, type: t(`types.${f.type}`) }),
                  })),
              ];
              return (
                <div key={role} className="min-w-0 space-y-1.5">
                  <Label htmlFor={id(role)}>{t(`roles.${role}`)}</Label>
                  <Select
                    items={options}
                    value={fields[role] || (required ? null : NONE)}
                    onValueChange={(v) =>
                      setFields((f) => ({ ...f, [role]: !v || v === NONE ? '' : v }))
                    }
                  >
                    <SelectTrigger id={id(role)} className="h-9 w-full">
                      <SelectValue placeholder={t('fieldPlaceholder')} />
                    </SelectTrigger>
                    <SelectContent>
                      {options.map((item) => (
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
          <form
            className="space-y-1.5"
            onSubmit={(e) => {
              e.preventDefault();
              if (name.trim() && !adding) void add();
            }}
          >
            <Label htmlFor={id('name')}>{t('nameLabel')}</Label>
            <div className="flex flex-wrap gap-2">
              <Input
                id={id('name')}
                autoComplete="off"
                spellCheck={false}
                className="min-w-0 flex-1 sm:max-w-72"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="meta.title"
                aria-describedby={id('name-hint')}
              />
              <Button
                type="submit"
                size="sm"
                variant="outline"
                className="h-9 gap-2"
                disabled={!name.trim() || adding}
              >
                {adding && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                {t('add')}
              </Button>
            </div>
            <p id={id('name-hint')} className="text-xs text-muted-foreground">
              {t('nameHint')}
            </p>
          </form>
        </>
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
          {payloadCmsReady(connection)
            ? t('pagesGoTo', {
                type: connection.collectionId ?? '',
                site: connection.siteName ?? connection.siteUrl,
              })
            : t('notReadyNote')}
        </p>
      </div>
    </div>
  );
}
