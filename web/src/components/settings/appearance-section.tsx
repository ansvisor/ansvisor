'use client';

import { useCallback, useEffect, useState, useSyncExternalStore } from 'react';
import { useTranslations } from 'next-intl';
import { useTheme } from 'next-themes';
import { toast } from 'sonner';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { useChatAgentic } from '@/components/providers/chat-agentic-provider';
import { useHiddenMenuSections } from '@/components/providers/menu-access-provider';
import { getOpenIn, saveOpenIn } from '@/lib/actions/chat-prefs';
import { OPEN_IN_CHOICES, type OpenIn } from '@/lib/chat/open-in';
import { CHAT_HREF } from '@/lib/dashboard-navigation';
import { menuSectionOf } from '@/lib/menu-access';
import { cn } from '@/lib/utils';
import { useSidebarStore } from '@/stores/use-sidebar-store';

const emptySubscribe = () => () => {};

/** Whether the page runs in the browser: the theme and the pin are only known there. */
function useMounted() {
  return useSyncExternalStore(
    emptySubscribe,
    useCallback(() => true, []),
    useCallback(() => false, []),
  );
}

const THEMES = ['system', 'light', 'dark'] as const;
type ThemeChoice = (typeof THEMES)[number];

/**
 * A small picture of a theme, drawn with the theme's own tokens: `.light` or
 * `.dark` scopes them (globals.css), so each shows the same in either theme.
 */
function ThemePane({ scheme, className }: { scheme: 'light' | 'dark'; className?: string }) {
  return (
    <div className={cn(scheme, 'flex h-full bg-background', className)}>
      <div className="w-1/4 border-e bg-sidebar" />
      <div className="min-w-0 flex-1 space-y-1.5 p-2">
        <div className="h-1.5 w-2/5 rounded-full bg-muted-foreground/40" />
        <div className="h-1.5 w-[70%] rounded-full bg-border" />
        <div className="h-1.5 w-[55%] rounded-full bg-border" />
      </div>
    </div>
  );
}

function ThemePreview({ theme }: { theme: ThemeChoice }) {
  return (
    <div aria-hidden className="h-20 overflow-hidden rounded-lg border">
      {theme === 'system' ? (
        <div className="grid h-full grid-cols-2">
          <ThemePane scheme="light" />
          <ThemePane scheme="dark" />
        </div>
      ) : (
        <ThemePane scheme={theme} />
      )}
    </div>
  );
}

/**
 * Theme: System, Light or Dark, the same setting as the sun/moon button at
 * the bottom of the menu and the account menu's (next-themes, kept per
 * browser), so each shows what the other picked. System follows the device.
 */
function ThemeCard() {
  const t = useTranslations('settings.appearance.theme');
  const { theme, setTheme } = useTheme();
  const mounted = useMounted();
  // Unknown before mount: nothing is marked until then, as the button shows light.
  const current = mounted ? theme : undefined;

  return (
    <Card data-slot="appearance-theme">
      <CardHeader>
        <CardTitle>{t('title')}</CardTitle>
        <CardDescription>{t('hint')}</CardDescription>
      </CardHeader>
      <CardContent>
        <fieldset aria-label={t('title')} className="grid gap-3 sm:grid-cols-3">
          {THEMES.map((choice) => {
            const on = current === choice;
            return (
              <label
                key={choice}
                className={cn(
                  'flex cursor-pointer flex-col gap-2.5 rounded-xl border p-2.5 transition-colors hover:bg-muted/50',
                  on && 'border-foreground ring-1 ring-foreground',
                )}
              >
                <ThemePreview theme={choice} />
                <span className="flex items-center gap-2 text-sm font-medium">
                  <input
                    type="radio"
                    name="appearance-theme"
                    value={choice}
                    checked={on}
                    onChange={() => setTheme(choice)}
                    className="accent-foreground"
                  />
                  {t(choice)}
                </span>
                {/* What System means, in words (owner, 1 Dec 2026): the preview alone didn't say it. */}
                {choice === 'system' && (
                  <span className="-mt-1.5 ps-6 text-xs text-muted-foreground">
                    {t('systemHint')}
                  </span>
                )}
              </label>
            );
          })}
        </fieldset>
      </CardContent>
    </Card>
  );
}

/**
 * Sidebar: Keep open or Auto-hide, the two states of the pin button at the
 * bottom of the menu (use-sidebar-store, kept per browser), so either
 * changes the other. Chat's screens keep their own rail, as before.
 */
function SidebarCard() {
  const t = useTranslations('settings.appearance.sidebar');
  const isCollapsed = useSidebarStore((s) => s.isCollapsed);
  const setCollapsed = useSidebarStore((s) => s.setCollapsed);
  const mounted = useMounted();
  const options = [
    { value: 'keep-open', collapsed: false, label: t('keepOpen'), hint: t('keepOpenHint') },
    { value: 'auto-hide', collapsed: true, label: t('autoHide'), hint: t('autoHideHint') },
  ];

  return (
    <Card data-slot="appearance-sidebar">
      <CardHeader>
        <CardTitle>{t('title')}</CardTitle>
        <CardDescription>{t('hint')}</CardDescription>
      </CardHeader>
      <CardContent>
        <fieldset aria-label={t('title')} className="grid gap-3">
          {options.map((option) => (
            <label key={option.value} className="flex cursor-pointer items-start gap-2.5 text-sm">
              <input
                type="radio"
                name="appearance-sidebar"
                value={option.value}
                checked={mounted && isCollapsed === option.collapsed}
                onChange={() => setCollapsed(option.collapsed)}
                className="mt-0.5 accent-foreground"
              />
              <span className="min-w-0">
                <span className="block font-medium">{option.label}</span>
                <span className="block text-muted-foreground">{option.hint}</span>
              </span>
            </label>
          ))}
        </fieldset>
      </CardContent>
    </Card>
  );
}

/**
 * Open Ansvisor in: where a sign-in with no page asked for opens (00572),
 * kept on the person for every device and saved as it is picked. Hidden
 * while the server says the new Chat is off for them (null).
 */
function OpenInCard() {
  const t = useTranslations('settings.appearance.openIn');
  const [choice, setChoice] = useState<OpenIn | null | undefined>(undefined);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let current = true;
    getOpenIn().then(
      (read) => {
        if (current) setChoice(read);
      },
      () => {
        if (current) setChoice(null);
      },
    );
    return () => {
      current = false;
    };
  }, []);

  async function pick(next: OpenIn) {
    if (!choice || next === choice) return;
    const before = choice;
    setChoice(next);
    setSaving(true);
    try {
      const saved = await saveOpenIn(next);
      if (!saved.ok) throw new Error('not saved');
      toast.success(t('saved'));
    } catch {
      setChoice(before);
      toast.error(t('saveFailed'));
    } finally {
      setSaving(false);
    }
  }

  if (choice === null) return null;
  return (
    <Card data-slot="appearance-open-in">
      <CardHeader>
        <CardTitle>{t('title')}</CardTitle>
        <CardDescription>{t('hint')}</CardDescription>
      </CardHeader>
      <CardContent>
        {choice === undefined ? (
          <Skeleton className="h-8 w-64" />
        ) : (
          <fieldset
            aria-label={t('title')}
            disabled={saving}
            className="inline-flex max-w-full flex-wrap rounded-lg border bg-muted/40 p-0.5 text-sm font-medium"
          >
            {OPEN_IN_CHOICES.map((option) => {
              const on = choice === option;
              return (
                <label
                  key={option}
                  className={cn(
                    'relative cursor-pointer rounded-md px-3.5 py-1.5 transition-colors has-focus-visible:ring-2 has-focus-visible:ring-ring/50',
                    on
                      ? 'bg-foreground text-background'
                      : 'text-muted-foreground hover:text-foreground',
                  )}
                >
                  <input
                    type="radio"
                    name="appearance-open-in"
                    value={option}
                    checked={on}
                    onChange={() => void pick(option)}
                    className="sr-only"
                  />
                  {t(option)}
                </label>
              );
            })}
          </fieldset>
        )}
      </CardContent>
    </Card>
  );
}

/**
 * Settings › Appearance (the redesign, 2026-11-30): how Ansvisor looks and
 * opens for the person. Open Ansvisor in only while the new Chat is on for
 * the workspace and Chat is on their menu: without it, there is only the
 * Workspace to open.
 */
export function AppearanceSection() {
  const chatAgentic = useChatAgentic();
  const hidden = useHiddenMenuSections();
  const chatOnMenu = chatAgentic && !hidden.has(menuSectionOf(CHAT_HREF) ?? '');

  return (
    <div className="space-y-6" data-slot="settings-appearance">
      <ThemeCard />
      <SidebarCard />
      {chatOnMenu && <OpenInCard />}
    </div>
  );
}
