'use client';

import { useEffect, useId, useMemo, useState, type ComponentType } from 'react';
import { useTranslations } from 'next-intl';
import { Building2, CornerDownLeft, FileText, MessageSquareText, Search } from 'lucide-react';
import { usePathname, useRouter } from '@/i18n/navigation';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { useExtensionNav } from '@/components/extensions/extension-slot';
import { useChatAgentic } from '@/components/providers/chat-agentic-provider';
import { useAdsOnMenu } from '@/components/providers/ads-provider';
import { useHiddenMenuSections } from '@/components/providers/menu-access-provider';
import { dashboardNav } from '@/config/dashboard';
import { useFeatureGate } from '@/hooks/use-feature-gate';
import { getPalettePrompts, type PalettePrompt } from '@/lib/actions/command-palette';
import { isEcommerceBrand } from '@/lib/brand-visibility';
import {
  brandPickHref,
  filterSection,
  isPaletteShortcut,
  movedIndex,
  paletteOwnsShortcut,
  palettePages,
} from '@/lib/command-palette';
import { getDashboardNavLabel, INTEGRATIONS_FOOT_ITEM } from '@/lib/dashboard-navigation';
import { hasPortfolio, PORTFOLIO_PATH } from '@/lib/portfolio';
import { cn } from '@/lib/utils';
import { useBrandStore } from '@/stores/use-brand-store';

/** How long a brand's prompts read for the palette are reused before it reads them again. */
const PROMPTS_FRESH_MS = 60_000;
const promptsRead = new Map<string, { at: number; prompts: PalettePrompt[] }>();

type Section = 'pages' | 'brands' | 'prompts';

interface Option {
  section: Section;
  key: string;
  label: string;
  /** A line under the label, or a tag after it. */
  detail?: string;
  icon: ComponentType<{ className?: string }>;
  run: () => void;
}

/**
 * The command palette (#3464): Cmd+K or Ctrl+K on every dashboard page but
 * Chat's (there it opens Chat's own search) finds a page of the person's
 * menu, a brand to switch to or one of the open brand's tracked prompts.
 * Arrow keys move, Enter opens, Esc closes and focus goes back where it was.
 */
export function CommandPalette() {
  const t = useTranslations('commandPalette');
  const pathname = usePathname();
  const [open, setOpen] = useState(false);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (!isPaletteShortcut(event) || !paletteOwnsShortcut(pathname)) return;
      event.preventDefault();
      setOpen((was) => !was);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [pathname]);

  // The body is the popup's: it is there only while the palette is open, so
  // each opening starts empty and reads the prompts afresh, and the dialog
  // hands the focus back to where it was when it closes.
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent
        showCloseButton={false}
        className="top-[15%] translate-y-0 gap-0 overflow-hidden p-0 sm:max-w-xl"
      >
        <DialogTitle className="sr-only">{t('title')}</DialogTitle>
        <DialogDescription className="sr-only">{t('description')}</DialogDescription>
        <PaletteBody onDone={() => setOpen(false)} />
      </DialogContent>
    </Dialog>
  );
}

function PaletteBody({ onDone }: { onDone: () => void }) {
  const t = useTranslations('commandPalette');
  const tNav = useTranslations('nav');
  const tSettings = useTranslations('settings');
  const router = useRouter();
  const pathname = usePathname();
  const listId = useId();
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);

  // The menu's own rules, as the sidebar reads them.
  const nav = useExtensionNav(dashboardNav);
  const chatAgentic = useChatAgentic();
  const ads = useAdsOnMenu();
  const hiddenSections = useHiddenMenuSections();
  const { canUse, isCloud } = useFeatureGate();
  const brands = useBrandStore((s) => s.brands);
  const activeBrandId = useBrandStore((s) => s.activeBrandId);
  const setActiveBrand = useBrandStore((s) => s.setActiveBrand);
  const activeBrand = brands.find((b) => b.id === activeBrandId) ?? null;

  const pages = useMemo(
    () =>
      palettePages(nav, {
        brandPrefs: { ecommerce: isEcommerceBrand(activeBrand) },
        hiddenSections,
        chatAgentic,
        canUse,
        ads,
        isCloud,
      }),
    [nav, activeBrand, hiddenSections, chatAgentic, canUse, ads, isCloud],
  );

  // The open brand's prompts: one read when the palette opens, reused for a minute.
  const cached = activeBrandId ? promptsRead.get(activeBrandId) : undefined;
  const [prompts, setPrompts] = useState<PalettePrompt[] | null>(cached?.prompts ?? null);
  const [promptsFailed, setPromptsFailed] = useState(false);
  useEffect(() => {
    if (!activeBrandId) return;
    const kept = promptsRead.get(activeBrandId);
    if (kept && Date.now() - kept.at < PROMPTS_FRESH_MS) return;
    let live = true;
    getPalettePrompts(activeBrandId)
      .then((read) => {
        promptsRead.set(activeBrandId, { at: Date.now(), prompts: read });
        if (live) setPrompts(read);
      })
      .catch(() => {
        if (live) setPromptsFailed(true);
      });
    return () => {
      live = false;
    };
  }, [activeBrandId]);

  const go = (href: string) => {
    onDone();
    router.push(href);
  };

  const pageLabel = (page: (typeof pages)[number]) =>
    // Named by its Settings section, as at the menu's foot.
    page.href === INTEGRATIONS_FOOT_ITEM.href
      ? tSettings('integrations')
      : page.parent
        ? `${getDashboardNavLabel(page.parent, tNav)} › ${getDashboardNavLabel(page.title, tNav)}`
        : getDashboardNavLabel(page.title, tNav);

  const options: Option[] = [
    ...filterSection(pages, query, pageLabel).map(
      (page): Option => ({
        section: 'pages',
        key: page.href,
        label: pageLabel(page),
        icon: page.icon ?? FileText,
        run: () => go(page.href),
      }),
    ),
    ...filterSection(brands, query, (brand) => brand.name).map(
      (brand): Option => ({
        section: 'brands',
        key: brand.id,
        label: brand.name,
        detail: brand.id === activeBrandId ? t('currentBrand') : undefined,
        icon: Building2,
        run: () => {
          const onPortfolio = hasPortfolio(brands) && pathname === PORTFOLIO_PATH;
          setActiveBrand(brand.id);
          const next = brandPickHref(pathname, brand.id, onPortfolio);
          if (next) go(next);
          else onDone();
        },
      }),
    ),
    ...filterSection(prompts ?? [], query, (prompt) => prompt.text, { needsQuery: true }).map(
      (prompt): Option => ({
        section: 'prompts',
        key: prompt.id,
        label: prompt.text,
        icon: MessageSquareText,
        run: () => go(`/dashboard/prompts/${prompt.id}`),
      }),
    ),
  ];
  const current = options.length ? Math.min(active, options.length - 1) : -1;
  const optionId = (i: number) => `${listId}-option-${i}`;

  // The option chosen with the arrows stays in view.
  useEffect(() => {
    if (current < 0) return;
    document.getElementById(optionId(current))?.scrollIntoView?.({ block: 'nearest' });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [current]);

  const onKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      setActive(movedIndex(current, event.key === 'ArrowDown' ? 1 : -1, options.length));
    } else if (event.key === 'Home' && event.ctrlKey) {
      event.preventDefault();
      setActive(0);
    } else if (event.key === 'End' && event.ctrlKey) {
      event.preventDefault();
      setActive(options.length - 1);
    } else if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
      event.preventDefault();
      if (current >= 0) options[current].run();
    }
  };

  const typed = query.trim() !== '';
  // Prompts' line under the list: still reading, not read, or what to type.
  const promptsNote = !activeBrandId
    ? null
    : promptsFailed
      ? t('promptsFailed')
      : prompts === null
        ? t('promptsLoading')
        : !typed && prompts.length > 0
          ? t('promptsHint')
          : null;

  const sections: { id: Section; title: string }[] = [
    { id: 'pages', title: t('pages') },
    { id: 'brands', title: t('brands') },
    { id: 'prompts', title: t('prompts') },
  ];

  return (
    <>
      <div className="flex items-center gap-2 border-b px-3">
        <Search aria-hidden className="size-4 shrink-0 text-muted-foreground" />
        <input
          type="text"
          role="combobox"
          aria-expanded
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={current >= 0 ? optionId(current) : undefined}
          aria-label={t('placeholder')}
          placeholder={t('placeholder')}
          autoComplete="off"
          spellCheck={false}
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setActive(0);
          }}
          onKeyDown={onKeyDown}
          className="h-12 min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-muted-foreground"
        />
      </div>

      <div
        id={listId}
        role="listbox"
        aria-label={t('title')}
        className="max-h-[min(60vh,26rem)] overflow-y-auto p-2"
      >
        {sections.map(({ id, title }) => {
          const inSection = options
            .map((option, index) => ({ option, index }))
            .filter(({ option }) => option.section === id);
          if (inSection.length === 0) return null;
          const headingId = `${listId}-${id}`;
          return (
            <div key={id} role="group" aria-labelledby={headingId} className="mb-1 last:mb-0">
              <div
                id={headingId}
                role="presentation"
                className="px-2 pt-2 pb-1 text-xs font-medium text-muted-foreground"
              >
                {title}
              </div>
              {inSection.map(({ option, index }) => {
                const Icon = option.icon;
                const selected = index === current;
                return (
                  <div
                    key={`${id}:${option.key}`}
                    id={optionId(index)}
                    role="option"
                    aria-selected={selected}
                    data-selected={selected || undefined}
                    // The focus stays in the box: a click picks without taking it.
                    onMouseDown={(e) => e.preventDefault()}
                    onMouseMove={() => index !== current && setActive(index)}
                    onClick={option.run}
                    className={cn(
                      'flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-sm',
                      selected ? 'bg-accent text-accent-foreground' : 'text-foreground',
                    )}
                  >
                    <Icon aria-hidden className="size-4 shrink-0 text-muted-foreground" />
                    <span className="min-w-0 flex-1 truncate">{option.label}</span>
                    {option.detail && (
                      <span className="shrink-0 text-xs text-muted-foreground">
                        {option.detail}
                      </span>
                    )}
                    {selected && (
                      <CornerDownLeft
                        aria-hidden
                        className="size-3.5 shrink-0 text-muted-foreground"
                      />
                    )}
                  </div>
                );
              })}
            </div>
          );
        })}
        {options.length === 0 && (
          <p className="px-2 py-6 text-center text-sm text-muted-foreground">
            {t('noResults', { query: query.trim() })}
          </p>
        )}
        {promptsNote && (
          <p className="px-2 pt-2 pb-1 text-xs text-muted-foreground">{promptsNote}</p>
        )}
      </div>

      {/* What the list holds now, for screen readers, as it changes. */}
      <p role="status" aria-live="polite" className="sr-only">
        {t('results', { count: options.length })}
      </p>

      <div className="flex items-center gap-3 border-t bg-muted/50 px-3 py-2 text-xs text-muted-foreground">
        <span>{t('keysMove')}</span>
        <span>{t('keysOpen')}</span>
        <span>{t('keysClose')}</span>
      </div>
    </>
  );
}
