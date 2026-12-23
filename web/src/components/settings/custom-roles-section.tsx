'use client';

import { createContext, useContext, useState } from 'react';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { Loader2, Lock, Pencil, Plus, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { InfoTip } from '@/components/settings/info-tip';
import { RoleDot } from '@/components/settings/role-dot';
import { useCaughtErrorText } from '@/hooks/use-server-error';
import { Link } from '@/i18n/navigation';
import {
  createCustomRole,
  deleteCustomRole,
  updateCustomRole,
  type CustomRole,
  type CustomRoleErrorCode,
  type CustomRolesView,
} from '@/lib/actions/custom-roles';
import {
  allowedPermissionsFor,
  PERMISSIONS,
  type CustomRoleBase,
  type Permission,
} from '@/lib/permissions';

/**
 * Custom roles (00670, #3649) in Settings › Team & access: the cards above
 * the Roles & permissions table, the editor an Admin makes and changes them
 * in, and the workspace's roles for the Members role picker (the context).
 */

/** The workspace's custom roles, for the Members table; null until read, or without the plan. */
export const CustomRolesContext = createContext<CustomRolesView | null>(null);

/** The custom roles Members may give: none without the plan. */
export function useGivableCustomRoles(): CustomRole[] {
  const view = useContext(CustomRolesContext);
  return view?.available ? view.roles : [];
}

/** A custom role by id, whatever the plan: a person keeps the one they hold. */
export function useCustomRole(id: string | null): CustomRole | null {
  const view = useContext(CustomRolesContext);
  return (id && view?.roles.find((r) => r.id === id)) || null;
}

/** The Members role picker's value for a custom role. */
export const customRoleValue = (id: string) => `custom:${id}`;

/** The custom role's id in a role picker's value, or null for a built-in role. */
export const customRoleIdOf = (value: string): string | null =>
  value.startsWith('custom:') ? value.slice('custom:'.length) : null;

/** The permissions in the editor's groups, in display order. */
const GROUPS: { key: 'everyone' | 'workspace' | 'people'; permissions: Permission[] }[] = [
  { key: 'everyone', permissions: ['view', 'daily'] },
  {
    key: 'workspace',
    permissions: ['prompts', 'tracking', 'ai', 'drafts', 'agents', 'publish'],
  },
  { key: 'people', permissions: ['members', 'billing'] },
];

export function CustomRolesSection({
  view,
  onChanged,
}: {
  view: CustomRolesView;
  onChanged: () => void;
}) {
  const t = useTranslations('settings.customRoles');
  const tSettings = useTranslations('settings');
  const [editing, setEditing] = useState<CustomRole | 'new' | null>(null);

  if (!view.available) {
    return (
      <div
        data-slot="custom-roles-locked"
        className="flex flex-wrap items-start gap-3 rounded-xl border border-dashed bg-muted/30 px-4 py-3.5"
      >
        <Lock className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
        <div className="min-w-0 flex-1 space-y-0.5">
          <p className="text-sm font-medium">{t('locked.title')}</p>
          <p className="text-sm text-muted-foreground">{t('locked.text')}</p>
        </div>
        <Link
          href="/dashboard/settings/billing"
          className="text-sm font-medium underline-offset-2 hover:underline"
        >
          {t('locked.cta')}
        </Link>
      </div>
    );
  }

  return (
    <section aria-labelledby="custom-roles-title" className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <h3 id="custom-roles-title" className="text-sm font-semibold">
            {t('title')}
          </h3>
          <InfoTip label={t('title')} text={t('lead')} />
        </div>
        {view.canManage && (
          <Button size="sm" variant="outline" onClick={() => setEditing('new')}>
            <Plus className="me-1 h-4 w-4" />
            {t('newRole')}
          </Button>
        )}
      </div>

      {view.roles.length === 0 ? (
        <p className="rounded-xl border px-4 py-3 text-sm text-muted-foreground">
          {view.canManage ? t('empty') : t('emptyNotAdmin')}
        </p>
      ) : (
        <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {view.roles.map((role) => (
            <li
              key={role.id}
              data-slot="custom-role-card"
              className="flex flex-col gap-1.5 rounded-xl border bg-card px-4 py-3"
            >
              <div className="flex items-center gap-2">
                <RoleDot role={role.baseRole} />
                <span className="min-w-0 truncate text-sm font-medium">{role.name}</span>
                <span className="rounded-full border px-1.5 py-px text-[11px] text-muted-foreground">
                  {t('badge')}
                </span>
              </div>
              {role.description && (
                <p className="line-clamp-2 text-sm text-muted-foreground">{role.description}</p>
              )}
              <div className="mt-auto flex items-center justify-between gap-2 pt-1">
                <span className="text-xs text-muted-foreground">
                  {t('basedOn', {
                    base: tSettings(`team_role_${role.baseRole}`),
                    count: role.members,
                  })}
                </span>
                {view.canManage && (
                  <Button size="xs" variant="ghost" onClick={() => setEditing(role)}>
                    <Pencil className="me-1 h-3.5 w-3.5" />
                    {t('edit')}
                  </Button>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}

      {editing && (
        <RoleEditor
          role={editing === 'new' ? null : editing}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            onChanged();
          }}
        />
      )}
    </section>
  );
}

/** A refusal in the person's language. */
function useRoleErrorText() {
  const t = useTranslations('settings.customRoles.errors');
  return (code: CustomRoleErrorCode) => t(code);
}

function RoleEditor({
  role,
  onClose,
  onSaved,
}: {
  role: CustomRole | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const t = useTranslations('settings.customRoles');
  const tSettings = useTranslations('settings');
  const caughtError = useCaughtErrorText();
  const errorText = useRoleErrorText();
  const [name, setName] = useState(role?.name ?? '');
  const [description, setDescription] = useState(role?.description ?? '');
  const [base, setBase] = useState<CustomRoleBase>(role?.baseRole ?? 'manager');
  const [picked, setPicked] = useState<Permission[]>(role?.permissions ?? ['view', 'daily']);
  const [busy, setBusy] = useState<'save' | 'delete' | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const allowed = allowedPermissionsFor(base);
  // Only what the base allows is kept: a new base drops the rest.
  const permissions = PERMISSIONS.filter(
    (p) => p === 'view' || (picked.includes(p) && allowed.includes(p)),
  );

  function toggle(permission: Permission, on: boolean) {
    setPicked((list) => (on ? [...list, permission] : list.filter((p) => p !== permission)));
  }

  async function save() {
    setBusy('save');
    try {
      const input = { name, description, baseRole: base, permissions };
      const result = role ? await updateCustomRole(role.id, input) : await createCustomRole(input);
      if ('error' in result) {
        toast.error(errorText(result.code));
        return;
      }
      toast.success(role ? t('editor.saved') : t('editor.created'));
      onSaved();
    } catch (error) {
      toast.error(caughtError(error, t('editor.failed')));
    } finally {
      setBusy(null);
    }
  }

  async function remove() {
    if (!role) return;
    setBusy('delete');
    try {
      const result = await deleteCustomRole(role.id);
      if ('error' in result) {
        toast.error(errorText(result.code));
        return;
      }
      toast.success(t('editor.deleted'));
      onSaved();
    } catch (error) {
      toast.error(caughtError(error, t('editor.failed')));
    } finally {
      setBusy(null);
    }
  }

  const baseOptions = (['manager', 'analyst'] as const).map((value) => ({
    value,
    label: tSettings(`team_role_${value}`),
  }));

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>{role ? t('editor.editTitle') : t('editor.newTitle')}</DialogTitle>
          <DialogDescription>{t('editor.description')}</DialogDescription>
        </DialogHeader>

        <div className="max-h-[60vh] space-y-4 overflow-y-auto pe-1">
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="custom-role-name">{t('editor.name')}</Label>
              <Input
                id="custom-role-name"
                value={name}
                maxLength={60}
                placeholder={t('editor.namePlaceholder')}
                onChange={(e) => setName(e.target.value)}
                disabled={busy !== null}
              />
            </div>
            <div className="space-y-1.5">
              <div className="flex items-center gap-1">
                <Label htmlFor="custom-role-base">{t('editor.base')}</Label>
                <InfoTip label={t('editor.base')} text={t('editor.baseHint')} />
              </div>
              <Select
                items={baseOptions}
                value={base}
                onValueChange={(v) => setBase(v as CustomRoleBase)}
                disabled={role !== null || busy !== null}
              >
                <SelectTrigger id="custom-role-base" className="w-full gap-2">
                  <RoleDot role={base} />
                  <SelectValue className="flex-1 text-start" />
                </SelectTrigger>
                <SelectContent>
                  {baseOptions.map((opt) => (
                    <SelectItem key={opt.value} value={opt.value}>
                      <span className="inline-flex items-center gap-2">
                        <RoleDot role={opt.value} />
                        {opt.label}
                      </span>
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {role && <p className="text-xs text-muted-foreground">{t('editor.baseFixed')}</p>}
            </div>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="custom-role-description">{t('editor.about')}</Label>
            <Textarea
              id="custom-role-description"
              value={description}
              maxLength={300}
              rows={2}
              onChange={(e) => setDescription(e.target.value)}
              disabled={busy !== null}
            />
          </div>

          <fieldset className="space-y-3">
            <legend className="text-sm font-medium">{t('editor.permissions')}</legend>
            {GROUPS.map((group) => (
              <div key={group.key} className="space-y-1">
                <p className="text-[11px] font-medium tracking-wider text-muted-foreground uppercase">
                  {t(`groups.${group.key}`)}
                </p>
                <ul className="divide-y rounded-lg border">
                  {group.permissions.map((permission) => {
                    const always = permission === 'view';
                    const possible = allowed.includes(permission);
                    const id = `custom-role-permission-${permission}`;
                    return (
                      <li key={permission} className="flex items-center gap-2.5 px-3 py-2">
                        <Checkbox
                          id={id}
                          checked={permissions.includes(permission)}
                          disabled={always || !possible || busy !== null}
                          onCheckedChange={(on) => toggle(permission, on === true)}
                        />
                        <Label
                          htmlFor={id}
                          className="min-w-0 flex-1 font-normal leading-snug text-foreground"
                        >
                          {t(`permissions.${permission}`)}
                        </Label>
                        {always ? (
                          <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
                            <Lock className="h-3 w-3" aria-hidden />
                            {t('editor.always')}
                          </span>
                        ) : !possible ? (
                          <span className="text-xs text-muted-foreground">
                            {t('editor.needsManager')}
                          </span>
                        ) : null}
                      </li>
                    );
                  })}
                </ul>
              </div>
            ))}
            <p className="flex items-start gap-1.5 text-xs text-muted-foreground">
              <Lock className="mt-0.5 h-3 w-3 shrink-0" aria-hidden />
              {t('editor.adminOnly')}
            </p>
          </fieldset>

          {role && role.members > 0 && (
            <p className="text-sm text-muted-foreground">
              {t('editor.holders', { count: role.members })}
            </p>
          )}

          {role && confirmDelete && (
            <div
              role="alert"
              className="space-y-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2.5 text-sm text-red-800 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-200"
            >
              <p>
                {t('editor.deleteConfirm', {
                  name: role.name,
                  count: role.members,
                  base: tSettings(`team_role_${role.baseRole}`),
                })}
              </p>
              <div className="flex gap-2">
                <Button size="sm" variant="destructive" onClick={remove} disabled={busy !== null}>
                  {busy === 'delete' && <Loader2 className="me-1.5 h-3.5 w-3.5 animate-spin" />}
                  {t('editor.delete')}
                </Button>
                <Button size="sm" variant="ghost" onClick={() => setConfirmDelete(false)}>
                  {t('editor.cancel')}
                </Button>
              </div>
            </div>
          )}
        </div>

        <DialogFooter className="sm:justify-between">
          {role ? (
            <Button
              variant="ghost"
              className="text-red-700 hover:text-red-800 dark:text-red-400 dark:hover:text-red-300"
              onClick={() => setConfirmDelete(true)}
              disabled={busy !== null || confirmDelete}
            >
              <Trash2 className="me-1.5 h-4 w-4" />
              {t('editor.delete')}
            </Button>
          ) : (
            <span />
          )}
          <div className="flex gap-2">
            <DialogClose render={<Button variant="outline" disabled={busy !== null} />}>
              {t('editor.cancel')}
            </DialogClose>
            <Button onClick={save} disabled={busy !== null || name.trim().length === 0}>
              {busy === 'save' && <Loader2 className="me-1.5 h-4 w-4 animate-spin" />}
              {role ? t('editor.save') : t('editor.create')}
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
