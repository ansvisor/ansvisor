'use client';

import { useEffect, useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import { forgetKept } from '@/lib/kept-reads';
import { createClient } from '@/lib/supabase/client';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Button } from '@/components/ui/button';
import { Separator } from '@/components/ui/separator';
import { cn } from '@/lib/utils';
import { usePlanContext } from '@/components/providers/plan-provider';
import { BillingSection } from '@/components/settings/billing-section';
import { TeamSection } from '@/components/settings/team-section';
import { AuthorsSection } from '@/components/settings/authors-section';
import { ContentSection } from '@/components/settings/content-section';
import { ApiKeysSection } from '@/components/settings/api-keys-section';
import { AiProvidersSection } from '@/components/settings/ai-providers-section';
import { NotificationsSection } from '@/components/settings/notifications-section';
import { IntegrationsSection } from '@/components/settings/integrations-section';
import { OrganizationSection } from '@/components/settings/organization-section';
import { WhiteLabelSection } from '@/components/settings/white-label-section';
import { MenuAccessSection } from '@/components/settings/menu-access-section';
import { ActivityLogSection } from '@/components/settings/activity-log-section';
import { TrashSection } from '@/components/settings/trash-section';
import { WorkAreasCard } from '@/components/settings/work-areas-card';
import { DeleteAccountCard } from '@/components/settings/delete-account-card';
import { TwoFactorCard } from '@/components/settings/two-factor-card';
import { LanguageTimeSection } from '@/components/settings/language-time-section';
import { AppearanceSection } from '@/components/settings/appearance-section';
import { BrandsSection, type BrandsSectionData } from '@/components/settings/brands-section';
import { BRANDS_SETTINGS_PATH } from '@/lib/brand-path';
import { useRouter } from '@/i18n/navigation';
import { useCanManageMenus } from '@/components/providers/menu-access-provider';
import { useChatAgentic } from '@/components/providers/chat-agentic-provider';
import { YourAccessSlot } from '@/components/chat-access/your-access-card';
import { ChatSettingsSection } from '@/components/chat-access/chat-settings-section';
import { countPendingAccessRequests } from '@/lib/actions/chat-access-requests';
import { Badge } from '@/components/ui/badge';
import { updateAccountName } from '@/lib/actions/organization';
import { Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import {
  hasSettingsSection,
  settingsSectionPath,
  teamSection,
  type SettingsSection,
} from './_sections';
import { HeaderWithAiUsage } from '@/components/ai-usage/ai-usage-meter';
import {
  SettingsDotMark,
  markSettingsSeen,
  settingsPlaceOf,
  useJoinedNames,
  useSettingsDots,
} from '@/components/layout/settings-dots';
import { useSettingsNav } from '@/components/settings/settings-nav';
import { useSettingsNavStore } from '@/stores/use-settings-nav-store';
import { SETTINGS_SEEN_KEYS, type SettingsState } from '@/lib/settings-dots';
import { useUserRole } from '@/hooks/use-user-role';
import { useBrandStore } from '@/stores/use-brand-store';
import { UserPlus } from 'lucide-react';
import { useExtensionSettingsSections } from '@/components/extensions/extension-slot';
import type { ExtensionSettingsKey } from '@/lib/extensions/access';

/**
 * Settings, opened on `section`: from its own address (/dashboard/settings/
 * ai-providers) or the older ?tab= one, which e-mails and the integrations'
 * OAuth return still use. Picking a section moves the address to it.
 * `extensionSection`: the address named an extension's section
 * (/dashboard/settings/x-<id>-<section>); it opens when that extension is on
 * for the workspace and the viewer may see it, else `section` does.
 * `brands`: Settings › Brands' list, read on the server by its own page
 * (settings/brands); Brands opened anywhere else goes to that page.
 */
export function SettingsView({
  section,
  extensionSection,
  brands,
}: {
  section: SettingsSection;
  extensionSection?: ExtensionSettingsKey;
  brands?: BrandsSectionData;
}) {
  const t = useTranslations('settings');
  const tAuth = useTranslations('auth');
  const { isCloud } = usePlanContext();
  const canManageMenus = useCanManageMenus();
  const chatAgentic = useChatAgentic();
  // Ask your Admin requests waiting for an Admin: the count on Roles & access.
  const [pendingRequests, setPendingRequests] = useState(0);
  const [requestsRead, setRequestsRead] = useState(0);
  useEffect(() => {
    if (!chatAgentic) return;
    let live = true;
    countPendingAccessRequests()
      .then((read) => {
        // A failed count shows none: the list itself says it couldn't load.
        if (live) setPendingRequests(read.ok ? read.count : 0);
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [chatAgentic, requestsRead]);
  // The sidebar's Settings menu shows the same count on Team & access.
  const setNavPendingRequests = useSettingsNavStore((s) => s.setPendingRequests);
  useEffect(() => {
    setNavPendingRequests(pendingRequests);
  }, [pendingRequests, setNavPendingRequests]);
  // Roles & access and Chat are the new Chat's: with it off, their addresses open Account.
  // With it on, Team's address opens Team, roles & access, where the team now is.
  const opened: SettingsSection =
    (section === 'roles-access' || section === 'chat') && !chatAgentic
      ? 'account'
      : section === 'team'
        ? teamSection(chatAgentic)
        : section;
  // An active extension's sections, after the app's own (none in the public build).
  const extensionSections = useExtensionSettingsSections();
  const openedExtension = extensionSections.find((x) => x.key === extensionSection)?.key;
  const [active, setActive] = useState<SettingsSection | ExtensionSettingsKey>(
    openedExtension ?? opened,
  );
  // An old link to Team, or an extension section that isn't there: the address names the
  // section it opened.
  useEffect(() => {
    if (opened !== section || (extensionSection && !openedExtension)) {
      window.history.replaceState(null, '', settingsSectionPath(window.location.pathname, opened));
    }
  }, [opened, section, extensionSection, openedExtension]);
  const activeExtension = extensionSections.find((x) => x.key === active);
  // The sidebar's Settings menu marks the section shown, also after an in-page
  // jump that only replaced the address; none once Settings closes.
  const setNavActive = useSettingsNavStore((s) => s.setActive);
  useEffect(() => {
    setNavActive(active);
    return () => setNavActive(null);
  }, [active, setNavActive]);

  // Settings' dots on the tabs (admins and managers); opening a tab clears its green.
  const { state: dotState } = useSettingsDots();
  const { canManage } = useUserRole();
  const brandId = useBrandStore((s) => s.activeBrandId);
  const place = settingsPlaceOf(active);
  useEffect(() => {
    if (canManage && place && place in SETTINGS_SEEN_KEYS) {
      markSettingsSeen(brandId, place as keyof typeof SETTINGS_SEEN_KEYS);
    }
  }, [canManage, place, brandId]);
  // Who joined since the last visit, kept while Members is open: the read clears it later.
  const [joinedNote, setJoinedNote] = useState<SettingsState['joined']>(null);
  if (place === 'members' && dotState?.joined && joinedNote === null) {
    setJoinedNote(dotState.joined);
  }
  const joinedNames = useJoinedNames();
  const membersRef = useRef<HTMLDivElement>(null);
  const tDots = useTranslations('settingsDots');

  // Brands' list is read on its own page: picked here, or named by an older
  // ?tab=brands, it opens there.
  const router = useRouter();
  const brandsElsewhere = active === 'brands' && !brands;
  useEffect(() => {
    if (brandsElsewhere) router.replace(BRANDS_SETTINGS_PATH);
  }, [brandsElsewhere, router]);

  const show = (next: SettingsSection | ExtensionSettingsKey) => {
    if (next === 'brands' && !brands) {
      router.push(BRANDS_SETTINGS_PATH);
      return;
    }
    setActive(next);
    window.history.replaceState(null, '', settingsSectionPath(window.location.pathname, next));
  };
  const [displayName, setDisplayName] = useState('');
  const [email, setEmail] = useState('');
  const [savingName, setSavingName] = useState(false);

  useEffect(() => {
    const supabase = createClient();
    supabase.auth.getUser().then(({ data: { user: u } }) => {
      setDisplayName(u?.user_metadata?.full_name ?? '');
      setEmail(u?.email ?? '');
    });
  }, []);

  async function handleSignOut() {
    const supabase = createClient();
    forgetKept();
    await supabase.auth.signOut();
    // A full load, not router.push + refresh: refreshing the page left
    // behind, now signed out, sent it to /sign-in?next=<that page>, and the
    // next sign-in opened it instead of the home.
    window.location.assign('/sign-in');
  }

  async function handleSaveAccount() {
    setSavingName(true);
    try {
      await updateAccountName(displayName);
      toast.success(t('saved'));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('accountSaveFailed'));
    } finally {
      setSavingName(false);
    }
  }

  // The sections in their groups, as the sidebar's Settings menu lists them.
  const navGroups = useSettingsNav();

  return (
    <div className="space-y-6">
      <HeaderWithAiUsage>
        <div>
          <h1 className="text-2xl font-bold tracking-tight">{t('title')}</h1>
          <p className="text-muted-foreground">{t('description')}</p>
        </div>
      </HeaderWithAiUsage>

      <Separator />

      <div className="space-y-6">
        {/* The sections, on narrow screens only: from md up the sidebar lists
            them (its Settings menu), and below md the sidebar is hidden. */}
        <nav
          aria-label={t('nav.label')}
          data-slot="settings-page-nav"
          className="space-y-4 md:hidden"
        >
          {navGroups.map((group) => (
            <div key={group.id} className="space-y-1">
              {group.title && (
                <div className="px-3 text-xs font-medium tracking-wider text-muted-foreground uppercase">
                  {group.title}
                </div>
              )}
              {group.items.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => show(item.id)}
                  aria-current={active === item.id ? 'page' : undefined}
                  className={cn(
                    'flex w-full items-center gap-3 rounded-md px-3 py-2 text-start text-sm font-medium transition-colors',
                    active === item.id
                      ? 'bg-accent text-accent-foreground'
                      : 'text-muted-foreground hover:bg-accent hover:text-accent-foreground',
                  )}
                >
                  <item.icon className="h-4 w-4 shrink-0" />
                  {item.label}
                  {item.dot && <SettingsDotMark dot={item.dot} className="align-middle" />}
                  {item.count > 0 && (
                    <Badge className="px-1.5 py-0 text-[10px] tabular-nums">{item.count}</Badge>
                  )}
                  {item.isNew && (
                    <Badge variant="secondary" className="px-1.5 py-0 text-[10px]">
                      {t('menuAccess.new')}
                    </Badge>
                  )}
                </button>
              ))}
            </div>
          ))}
        </nav>

        {/* Main content — only active section shown */}
        <div>
          {/* Who joined since the last visit, with the way to their role and menu access. */}
          {place === 'members' && joinedNote && (
            <p
              data-slot="members-joined"
              className="mb-4 flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg border bg-muted/40 px-3 py-2 text-sm"
            >
              <UserPlus className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
              <span className="min-w-0 flex-1">
                {tDots('membersNote', {
                  count: joinedNote.count,
                  names: joinedNames(joinedNote.names, joinedNote.count),
                })}
              </span>
              <button
                type="button"
                className="font-medium underline underline-offset-2 hover:text-foreground"
                onClick={() => membersRef.current?.scrollIntoView({ behavior: 'smooth' })}
              >
                {tDots('setRoles')}
              </button>
              {canManageMenus && (
                <button
                  type="button"
                  className="font-medium underline underline-offset-2 hover:text-foreground"
                  onClick={() => show('menu-access')}
                >
                  {tDots('menuAccess')}
                </button>
              )}
            </p>
          )}

          {/* Profile (Account's address): the name, sign-in details and sign-out.
              The time zone and language are in Language & time (2026-11-30). */}
          {active === 'account' && (
            <Card>
              <CardHeader>
                <CardTitle>{t('profile')}</CardTitle>
                <CardDescription>{t('accountDescription')}</CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="space-y-2">
                  <Label htmlFor="name">{t('displayName')}</Label>
                  <Input
                    id="name"
                    placeholder={t('displayNamePlaceholder')}
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="email">{t('email')}</Label>
                  <Input
                    id="email"
                    type="email"
                    placeholder={tAuth('emailPlaceholder')}
                    value={email}
                    onChange={() => {}}
                    disabled
                  />
                </div>
                <Button onClick={handleSaveAccount} disabled={savingName || !displayName.trim()}>
                  {savingName && <Loader2 className="me-2 h-4 w-4 animate-spin" />}
                  {t('save')}
                </Button>
                <Separator className="my-2" />
                <Button
                  variant="outline"
                  onClick={handleSignOut}
                  className="text-destructive hover:text-destructive"
                >
                  {tAuth('signOut')}
                </Button>
              </CardContent>
            </Card>
          )}

          {/* Two-factor authentication (#3482), under the sign-in details. */}
          {active === 'account' && <TwoFactorCard className="mt-6" />}

          {/* What the person may do, in the app and through Chat (CHAT-20 §4b). */}
          {active === 'account' && chatAgentic && <YourAccessSlot className="mt-6" />}

          {/* What the person works on or leads: it narrows their own menu. */}
          {active === 'account' && (
            <div className="mt-6">
              <WorkAreasCard />
            </div>
          )}

          {/* Delete account, last on the page (owner decisions, 2026-12-07). */}
          {active === 'account' && email && <DeleteAccountCard email={email} />}

          {/* The person's time zone and screens' language, each saved as it is picked. */}
          {active === 'language' && <LanguageTimeSection />}

          {/* Theme, sidebar and where a sign-in opens. */}
          {active === 'appearance' && <AppearanceSection />}

          {/* Brands: each brand's row opens its settings (settings/brands/[id]). */}
          {active === 'brands' && brands && <BrandsSection {...brands} />}

          {/* Organization */}
          {active === 'organization' && <OrganizationSection />}

          {active === 'white-label' && hasSettingsSection('white-label', { isCloud }) && (
            <WhiteLabelSection />
          )}

          {/* Team */}
          {active === 'team' && (
            <div ref={membersRef}>
              <TeamSection />
            </div>
          )}

          {/* Team & access: Members (the team, with the roles' columns, and its
              invitations), Roles & permissions and Requests, as tabs. */}
          {active === 'roles-access' && chatAgentic && (
            <div ref={membersRef}>
              <TeamSection
                withChatAccess
                pendingRequests={pendingRequests}
                onRequestsChanged={() => setRequestsRead((n) => n + 1)}
              />
            </div>
          )}

          {active === 'menu-access' && <MenuAccessSection />}

          {/* Who changed what (00602): Admins, on a plan with it; locked on the others. */}
          {active === 'activity-log' && <ActivityLogSection />}
          {active === 'trash' && <TrashSection />}

          {active === 'authors' && hasSettingsSection('authors', { isCloud }) && <AuthorsSection />}

          {active === 'content' && hasSettingsSection('content', { isCloud }) && <ContentSection />}

          {active === 'notifications' && <NotificationsSection />}

          {active === 'integrations' && <IntegrationsSection />}

          {/* MCP & API Keys */}
          {active === 'api-keys' && <ApiKeysSection />}

          {/* AI Providers (cloud BYOK) */}
          {active === 'ai-providers' && isCloud && <AiProvidersSection />}

          {active === 'chat' && chatAgentic && <ChatSettingsSection />}

          {/* Billing */}
          {active === 'billing' && isCloud && <BillingSection />}

          {/* An extension's section, while it is on for the workspace. */}
          {activeExtension && <activeExtension.component brandId={brandId ?? null} />}
        </div>
      </div>
    </div>
  );
}
