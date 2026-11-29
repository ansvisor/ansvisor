'use client';

import { useEffect, useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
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
import { WorkAreasCard } from '@/components/settings/work-areas-card';
import { TimeZoneField } from '@/components/settings/time-zone-field';
import { LanguageField } from '@/components/settings/language-field';
import { useCanManageMenus } from '@/components/providers/menu-access-provider';
import { useChatAgentic } from '@/components/providers/chat-agentic-provider';
import { RolesAccessSection } from '@/components/chat-access/roles-access-section';
import { YourAccessSlot } from '@/components/chat-access/your-access-card';
import { ChatSettingsSection } from '@/components/chat-access/chat-settings-section';
import { countPendingAccessRequests } from '@/lib/actions/chat-access-requests';
import { Badge } from '@/components/ui/badge';
import { updateAccountName } from '@/lib/actions/organization';
import { Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import {
  SETTINGS_SECTIONS,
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
 */
export function SettingsView({
  section,
  extensionSection,
}: {
  section: SettingsSection;
  extensionSection?: ExtensionSettingsKey;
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

  // Settings' dots on the tabs (admins and managers); opening a tab clears its green.
  const { dots, state: dotState } = useSettingsDots();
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

  const show = (next: SettingsSection | ExtensionSettingsKey) => {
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

  const labels: Record<SettingsSection, string> = {
    account: t('account'),
    organization: t('organization'),
    'white-label': t('whiteLabel.title'),
    team: t('team'),
    // The team is in it with the new Chat on (owner, 2026-11-09).
    'roles-access': t('teamRolesAccess'),
    'menu-access': t('menuAccess.title'),
    authors: t('authors.title'),
    content: t('content.title'),
    notifications: t('notifications'),
    integrations: t('integrations'),
    'api-keys': t('apiKeys'),
    'ai-providers': t('aiProviders'),
    billing: t('billing'),
    chat: t('chatSettings'),
  };
  // AI Providers (bring your own key) and Billing are cloud-only: self-host
  // operators set ANTHROPIC_API_KEY in their own env.
  // Menu access is listed for admins and the managers they let change menus,
  // Roles & access and Chat for everyone while the new Chat is on.
  const navItems = SETTINGS_SECTIONS.filter(
    (id) =>
      hasSettingsSection(id, { isCloud }) &&
      (id !== 'menu-access' || canManageMenus) &&
      ((id !== 'roles-access' && id !== 'chat') || chatAgentic) &&
      // With the new Chat on, Team is in Team, roles & access.
      (id !== 'team' || !chatAgentic),
  ).map((id) => {
    const at = settingsPlaceOf(id);
    return { id, label: labels[id], dot: at ? (dots[at] ?? null) : null };
  });
  const extensionItems = extensionSections.map((x) => ({ id: x.key, label: x.label }));

  return (
    <div className="space-y-6">
      <HeaderWithAiUsage>
        <div>
          <h1 className="text-2xl font-bold tracking-tight">{t('title')}</h1>
          <p className="text-muted-foreground">{t('description')}</p>
        </div>
      </HeaderWithAiUsage>

      <Separator />

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        {/* Sidebar nav */}
        <nav className="space-y-1">
          {navItems.map((item) => (
            <button
              key={item.id}
              onClick={() => show(item.id)}
              className={cn(
                'w-full text-start rounded-md px-3 py-2 text-sm font-medium transition-colors',
                active === item.id
                  ? 'bg-accent text-accent-foreground'
                  : 'text-muted-foreground hover:bg-accent hover:text-accent-foreground',
              )}
            >
              {item.label}
              {item.dot && <SettingsDotMark dot={item.dot} className="ms-2 align-middle" />}
              {item.id === 'roles-access' && pendingRequests > 0 && (
                <Badge className="ms-2 px-1.5 py-0 text-[10px] tabular-nums">
                  {pendingRequests}
                </Badge>
              )}
              {item.id === 'menu-access' && (
                <Badge variant="secondary" className="ms-2 px-1.5 py-0 text-[10px]">
                  {t('menuAccess.new')}
                </Badge>
              )}
            </button>
          ))}
          {extensionItems.map((item) => (
            <button
              key={item.id}
              onClick={() => show(item.id)}
              aria-current={active === item.id ? 'page' : undefined}
              className={cn(
                'w-full text-start rounded-md px-3 py-2 text-sm font-medium transition-colors',
                active === item.id
                  ? 'bg-accent text-accent-foreground'
                  : 'text-muted-foreground hover:bg-accent hover:text-accent-foreground',
              )}
            >
              {item.label}
            </button>
          ))}
        </nav>

        {/* Main content — only active section shown */}
        <div className="lg:col-span-2">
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

          {/* Account */}
          {active === 'account' && (
            <Card>
              <CardHeader>
                <CardTitle>{t('account')}</CardTitle>
                <CardDescription>{t('accountDescription')}</CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="space-y-2">
                  <Label htmlFor="name">{t('displayName')}</Label>
                  <Input
                    id="name"
                    placeholder="Your name"
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="email">{t('email')}</Label>
                  <Input
                    id="email"
                    type="email"
                    placeholder="you@company.com"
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
                {/* Saved as it changes, apart from Save changes above. */}
                <TimeZoneField />
                <Separator className="my-2" />
                {/* The language of their own screens (LOC-005), saved as it is picked. */}
                <LanguageField />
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

          {/* What the person may do, in the app and through Chat (CHAT-20 §4b). */}
          {active === 'account' && chatAgentic && <YourAccessSlot className="mt-6" />}

          {/* What the person works on or leads: it narrows their own menu. */}
          {active === 'account' && (
            <div className="mt-6">
              <WorkAreasCard />
            </div>
          )}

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

          {/* Team, roles & access: the team and its invitations, then the roles and access. */}
          {active === 'roles-access' && chatAgentic && (
            <div ref={membersRef} className="space-y-6">
              {/* One members table: the team's, with the roles' columns (owner, 2026-11-09). */}
              <TeamSection withChatAccess />
              <RolesAccessSection
                showMembers={false}
                onRequestsChanged={() => setRequestsRead((n) => n + 1)}
              />
            </div>
          )}

          {active === 'menu-access' && <MenuAccessSection />}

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
