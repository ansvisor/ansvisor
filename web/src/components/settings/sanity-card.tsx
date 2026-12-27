'use client';

import { useEffect, useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { AlertTriangle, Loader2, Layers, Unplug } from 'lucide-react';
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
  SANITY_ROLES,
  connectSanity,
  disconnectSanity,
  listSanityTypes,
  readSanity,
  readSanityType,
  saveSanitySettings,
  sanityReady,
  sanitySite,
  type SanityBodyFormat,
  type SanityConnection,
  type SanityFieldType,
  type SanityRole,
  type SanityType,
} from '@/lib/sanity-client';
import { useBrandStore } from '@/stores/use-brand-store';
import { useReportIntegration } from './integration-status';

/**
 * Send to CMS → Sanity (#2160; 00738): the active brand's Sanity project.
 * Admins and managers connect a dataset with an API token, pick the document
 * type and the fields pages go to, replace the token and disconnect; members
 * see where pages go. Types and fields come from the documents the dataset
 * holds: one that none of them shows is typed by name. Pages go as draft
 * documents, published in Sanity.
 */
export function SanityCard() {
  const t = useTranslations('settings.sanity');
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
    connection: SanityConnection | null;
    failed: boolean;
  } | null>(null);
  // Replacing the token, for the brand it was asked for.
  const [replacingFor, setReplacingFor] = useState<string | null>(null);
  const replacing = replacingFor !== null && replacingFor === activeBrandId;
  const [disconnecting, setDisconnecting] = useState(false);

  useEffect(() => {
    if (!activeBrandId) return;
    let cancelled = false;
    readSanity(activeBrandId).then((result) => {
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
  const setConnection = (next: SanityConnection | null) =>
    setRead((r) => (r && r.brandId === activeBrandId ? { ...r, connection: next } : r));
  const site = connection ? sanitySite(connection) : '';
  const ready = sanityReady(connection);

  // Its state for its card on Settings › Integrations, as this card reads it.
  useReportIntegration(
    'sanity',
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
    const result = await disconnectSanity(activeBrandId);
    setDisconnecting(false);
    if (!result.ok) {
      if (result.code === 'subscription') openUpgrade();
      else toast.error(t(`errors.${result.code}`, { slug: '{slug}' }));
      return;
    }
    setConnection(null);
    setReplacingFor(null);
    // The token works until it's deleted in Sanity.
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
              {t('project', { project: connection.projectId, dataset: connection.dataset })}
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
                ? t('pagesGoTo', { type: connection.typeId ?? '', site })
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
            // Connecting again, the project as it was.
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
const CONNECT = frictionFlow('cms_connect', { target: 'sanity' });

/** What every API token Sanity makes is made of. */
const TOKEN = /^[A-Za-z0-9._-]{40,1024}$/;

/** The project, its dataset and an API token: the token goes to the API once. */
function TokenForm({
  brandId,
  initial,
  onConnected,
  onCancel,
}: {
  brandId: string;
  initial: SanityConnection | null;
  onConnected: (connection: SanityConnection) => void;
  onCancel?: () => void;
}) {
  const t = useTranslations('settings.sanity');
  const { guard, openUpgrade } = useUpgradeGate();
  const tActions = useTranslations('readOnly.actions');
  const [projectId, setProjectId] = useState(initial?.projectId ?? '');
  const [dataset, setDataset] = useState(initial?.dataset ?? 'production');
  const [token, setToken] = useState('');
  const [connecting, setConnecting] = useState(false);
  const id = (field: string) => `sanity-${field}-${brandId}`;
  const bare = token.replace(/\s+/g, '');
  const wrongShape = bare !== '' && !TOKEN.test(bare);
  const ready = projectId.trim() && dataset.trim() && bare && !wrongShape;

  const connect = async () => {
    setConnecting(true);
    CONNECT.started();
    const result = await connectSanity(brandId, {
      projectId: projectId.trim(),
      dataset: dataset.trim(),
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
  const connectProject = guard(() => void connect(), { action: tActions('connectCms') });

  return (
    <form
      className="space-y-3"
      onSubmit={(e) => {
        e.preventDefault();
        if (ready && !connecting) connectProject();
      }}
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="min-w-0 space-y-1.5">
          <Label htmlFor={id('project')}>{t('projectLabel')}</Label>
          <Input
            id={id('project')}
            autoComplete="off"
            spellCheck={false}
            value={projectId}
            onChange={(e) => setProjectId(e.target.value)}
            placeholder="abc12345"
          />
        </div>
        <div className="min-w-0 space-y-1.5">
          <Label htmlFor={id('dataset')}>{t('datasetLabel')}</Label>
          <Input
            id={id('dataset')}
            autoComplete="off"
            spellCheck={false}
            value={dataset}
            onChange={(e) => setDataset(e.target.value)}
            placeholder="production"
          />
        </div>
        <div className="min-w-0 space-y-1.5 sm:col-span-2">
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

/** The kinds of field each part of a page takes, as the API checks them. */
const ROLE_TYPES: Record<SanityRole, readonly SanityFieldType[]> = {
  title: ['text'],
  body: ['blocks', 'text'],
  slug: ['slug', 'text'],
  excerpt: ['text'],
  metaTitle: ['text'],
  metaDescription: ['text'],
  jsonLd: ['text'],
};
/** The parts every page needs a field for. */
const REQUIRED: readonly SanityRole[] = ['title', 'body'];
/** A Select's "none", and its "one that isn't listed": no name Sanity takes. */
const NONE = '__none';
const OTHER = '__other';

/** The field of a document type each part of a page goes to, by its name, when it has one. */
function guessFields(type: SanityType): Record<SanityRole, string> {
  const guess = (role: SanityRole, names: string[]) =>
    type.fields.find((f) => ROLE_TYPES[role].includes(f.type) && names.includes(f.id.toLowerCase()))
      ?.id ?? '';
  return {
    title: guess('title', ['title', 'name', 'headline']),
    body: guess('body', ['body', 'content', 'text']),
    slug: guess('slug', ['slug']),
    excerpt: guess('excerpt', ['excerpt', 'summary', 'description']),
    metaTitle: guess('metaTitle', ['metatitle', 'seotitle']),
    metaDescription: guess('metaDescription', ['metadescription', 'seodescription']),
    jsonLd: guess('jsonLd', ['jsonld', 'structureddata']),
  };
}

/** A document type's fields one part of a page can go to. */
const fieldsFor = (type: SanityType, role: SanityRole) =>
  type.fields.filter((f) => ROLE_TYPES[role].includes(f.type));

/** Where pages go: the document type, the field each part of a page goes to, and the live address. */
function WhereForm({
  brandId,
  connection,
  onSaved,
}: {
  brandId: string;
  connection: SanityConnection;
  onSaved: (connection: SanityConnection) => void;
}) {
  const t = useTranslations('settings.sanity');
  const { guard, openUpgrade } = useUpgradeGate();
  const tActions = useTranslations('readOnly.actions');
  // The types the dataset holds documents of.
  const [types, setTypes] = useState<string[] | null>(null);
  const [failed, setFailed] = useState(false);
  // A type none of its documents shows, typed by name.
  const [otherType, setOtherType] = useState(false);
  const [typeName, setTypeName] = useState(connection.typeId ?? '');
  const [reading, setReading] = useState(false);
  // The last type asked for: an answer for another is late.
  const asked = useRef(0);
  const [type, setType] = useState<SanityType | null>(null);
  const [fields, setFields] = useState<Record<SanityRole, string>>(connection.fields);
  // The parts whose field is typed by name.
  const [typed, setTyped] = useState<Partial<Record<SanityRole, boolean>>>({});
  const [bodyFormat, setBodyFormat] = useState<SanityBodyFormat>(connection.bodyFormat);
  const [liveUrl, setLiveUrl] = useState(connection.liveUrl ?? '');
  const [saving, setSaving] = useState(false);
  const id = (field: string) => `sanity-${field}-${brandId}`;

  useEffect(() => {
    let cancelled = false;
    const request = asked;
    void (async () => {
      const [listed, saved] = await Promise.all([
        listSanityTypes(brandId),
        connection.typeId ? readSanityType(brandId, connection.typeId) : null,
      ]);
      if (cancelled) return;
      if (!listed.ok || (saved && !saved.ok)) return setFailed(true);
      setType(saved?.type ?? null);
      setOtherType(Boolean(connection.typeId && !listed.types.includes(connection.typeId)));
      setTypes(listed.types);
    })();
    return () => {
      cancelled = true;
      request.current++;
    };
  }, [brandId, connection.typeId]);

  const read = async (name: string) => {
    const turn = ++asked.current;
    setType(null);
    setReading(true);
    const result = await readSanityType(brandId, name);
    if (turn !== asked.current) return;
    setReading(false);
    if (!result.ok) {
      if (result.code === 'subscription') openUpgrade();
      else toast.error(t(`errors.${result.code}`, { slug: '{slug}' }));
      return;
    }
    // The fields saved for this type stay; another's are guessed.
    const same = result.type.id === connection.typeId;
    setFields(same ? connection.fields : guessFields(result.type));
    setBodyFormat(same ? connection.bodyFormat : 'blocks');
    setTyped({});
    setType(result.type);
  };
  const save = async () => {
    if (!type) return;
    setSaving(true);
    const result = await saveSanitySettings(brandId, {
      typeId: type.id,
      fields: Object.fromEntries(SANITY_ROLES.map((role) => [role, fields[role].trim()])) as Record<
        SanityRole,
        string
      >,
      bodyFormat,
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

  const picked = Object.values(fields)
    .map((name) => name.trim())
    .filter(Boolean);
  const twice = new Set(picked).size !== picked.length;
  const canSave =
    Boolean(type) &&
    REQUIRED.every((role) => fields[role].trim()) &&
    liveUrl.includes('{slug}') &&
    !twice;
  const typeByName = otherType || !types.length;
  const typeItems = [
    ...types.map((name) => ({ value: name, label: name })),
    { value: OTHER, label: t('otherType') },
  ];
  // What a body field takes is asked only when no document shows it.
  const bodySeen = type?.fields.some((f) => f.id === fields.body.trim());
  const formatItems = [
    { value: 'blocks', label: t('types.blocks') },
    { value: 'text', label: t('types.markdown') },
  ];

  return (
    <div className="space-y-3">
      <p className="text-sm font-medium">{t('whereTitle')}</p>
      {types.length > 0 && (
        <div className="space-y-1.5">
          <Label htmlFor={id('type')}>{t('typeLabel')}</Label>
          <Select
            items={typeItems}
            value={otherType ? OTHER : (type?.id ?? (reading ? typeName : null))}
            onValueChange={(v) => {
              if (!v) return;
              setOtherType(v === OTHER);
              if (v === OTHER) {
                asked.current++;
                setReading(false);
                setType(null);
                setTypeName('');
                return;
              }
              setTypeName(v);
              void read(v);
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
      )}
      {typeByName && (
        <form
          className="space-y-1.5"
          onSubmit={(e) => {
            e.preventDefault();
            if (typeName.trim() && !reading) void read(typeName.trim());
          }}
        >
          <Label htmlFor={id('type-name')}>{t('typeNameLabel')}</Label>
          <div className="flex flex-wrap gap-2">
            <Input
              id={id('type-name')}
              autoComplete="off"
              spellCheck={false}
              className="min-w-0 flex-1 sm:max-w-72"
              value={typeName}
              onChange={(e) => {
                asked.current++;
                setReading(false);
                setTypeName(e.target.value);
                setType(null);
              }}
              placeholder="post"
              aria-describedby={id('type-name-hint')}
            />
            <Button
              type="submit"
              size="sm"
              variant="outline"
              className="h-9 gap-2"
              disabled={!typeName.trim() || reading}
            >
              {reading && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              {t('check')}
            </Button>
          </div>
          <p id={id('type-name-hint')} className="text-xs text-muted-foreground">
            {t('typeNameHint')}
          </p>
        </form>
      )}
      {reading && !typeByName && <Skeleton className="h-24 w-full" />}
      {type && (
        <>
          <p className="text-xs text-muted-foreground">
            {t(type.fields.length ? 'fieldsHint' : 'noDocuments')}
          </p>
          <div className="grid gap-3 sm:grid-cols-2">
            {SANITY_ROLES.map((role) => {
              const required = REQUIRED.includes(role);
              const known = fieldsFor(type, role);
              const value = fields[role];
              const byName =
                !known.length ||
                typed[role] ||
                (value !== '' && !known.some((f) => f.id === value));
              const items = [
                ...(required ? [] : [{ value: NONE, label: t('none') }]),
                ...known.map((f) => ({
                  value: f.id,
                  label: t('fieldOption', {
                    name: f.id,
                    type: t(`types.${f.type as Exclude<SanityFieldType, 'other'>}`),
                  }),
                })),
                { value: OTHER, label: t('otherField') },
              ];
              return (
                <div key={role} className="min-w-0 space-y-1.5">
                  <Label htmlFor={id(known.length ? role : `${role}-name`)}>
                    {t(`roles.${role}`)}
                  </Label>
                  {known.length > 0 && (
                    <Select
                      items={items}
                      value={byName ? OTHER : value || (required ? null : NONE)}
                      onValueChange={(v) => {
                        setTyped((now) => ({ ...now, [role]: v === OTHER }));
                        setFields((f) => ({
                          ...f,
                          [role]: !v || v === NONE || v === OTHER ? '' : v,
                        }));
                      }}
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
                  )}
                  {byName && (
                    <Input
                      id={id(`${role}-name`)}
                      autoComplete="off"
                      spellCheck={false}
                      value={value}
                      onChange={(e) => {
                        // Typed until another is picked, even once it spells a listed one.
                        setTyped((now) => ({ ...now, [role]: true }));
                        setFields((f) => ({ ...f, [role]: e.target.value }));
                      }}
                      placeholder={t('fieldName')}
                      aria-label={
                        known.length ? `${t(`roles.${role}`)}: ${t('fieldName')}` : undefined
                      }
                    />
                  )}
                </div>
              );
            })}
            {fields.body.trim() && !bodySeen && (
              <div className="min-w-0 space-y-1.5">
                <Label htmlFor={id('body-format')}>{t('bodyFormatLabel')}</Label>
                <Select
                  items={formatItems}
                  value={bodyFormat}
                  onValueChange={(v) => setBodyFormat(v === 'text' ? 'text' : 'blocks')}
                >
                  <SelectTrigger id={id('body-format')} className="h-9 w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {formatItems.map((item) => (
                      <SelectItem key={item.value} value={item.value}>
                        {item.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            )}
          </div>
        </>
      )}
      {type && twice && (
        <p className="text-xs text-amber-700 dark:text-amber-400">{t('pickedTwice')}</p>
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
          {sanityReady(connection)
            ? t('pagesGoTo', { type: connection.typeId ?? '', site: sanitySite(connection) })
            : t('notReadyNote')}
        </p>
      </div>
    </div>
  );
}
