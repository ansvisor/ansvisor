'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Code,
  Loader2,
  ExternalLink,
  MessageCircle,
  MessageSquare,
  MousePointer2,
  Plug,
} from 'lucide-react';
import { Link, usePathname, useRouter } from '@/i18n/navigation';
import { Button } from '@/components/ui/button';
import { buttonVariants } from '@/components/ui/button-variants';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { siteConfig } from '@/config/site';
import { getMcpEndpoint } from '@/lib/mcp/endpoint';
import {
  claudeCodeSignInCommand,
  cursorKeySnippet,
  vscodeInstallLink,
  vscodeKeySnippet,
  vscodeSignInSnippet,
} from '@/lib/mcp/connect-snippets';
import { formatDate } from '@/lib/format';
import {
  canWrite,
  connectAppOf,
  fetchConnections,
  type ConnectedAppRow,
  type ConnectionsList,
} from '@/lib/mcp/connections-client';
import {
  isConnectApp,
  useConnectAiAppsStore,
  type ConnectApp,
} from '@/stores/use-connect-ai-apps-store';
import { cn } from '@/lib/utils';
import { SEGMENT_ON, SEGMENT_OFF } from '@/components/ui/segmented';

/**
 * Connect AI apps (MCP), opened from the menu item under Chat: pick an app,
 * then its steps. Claude and ChatGPT sign in to Ansvisor (MCP over OAuth,
 * #2141), and so does VS Code, installed in one click (its sign-in returns to
 * a loopback address); Cursor uses an API key, as Ansvisor refuses its
 * sign-in's app:// return address (lib/mcp-oauth/redirect-uris.ts);
 * any other client gets the address or a key. With app sign-in off
 * (MCP_OAUTH_ENABLED=false: the connections list answers 404), every app is
 * shown its key setup. No brand logos: generic icons and plain names.
 * Settings › MCP & API Keys stays where keys and apps are managed.
 */

type AppId = ConnectApp;
type View = 'pick' | AppId | 'connected';

/** How often the window looks for the app the person is connecting. */
const POLL_MS = 3000;
/** After this long without the app, the window offers tips. */
const TIPS_AFTER_MS = 120_000;

const SETTINGS_HREF = '/dashboard/settings/api-keys';
const GUIDE_URL = `${siteConfig.links.docs}/guides/mcp-server`;

/** The window's main button: green, as the owner chose (29 Nov), readable in both themes. */
const GREEN_BUTTON =
  'bg-emerald-700 text-white hover:bg-emerald-800 dark:bg-emerald-400 dark:text-emerald-950 dark:hover:bg-emerald-300';
const GREEN_PILL = 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400';

const ICONS: Record<AppId, React.ComponentType<{ className?: string }>> = {
  claude: MessageCircle,
  chatgpt: MessageSquare,
  cursor: MousePointer2,
  vscode: Code,
  other: Plug,
};

/**
 * Why apps can't sign in, if they can't: app sign-in is off here (the
 * connections list answers 404), or the workspace is in its free trial or its
 * plan has ended (the list's access: the consent page refuses both).
 */
type Blocked = 'off' | 'trial' | 'ended' | null;

interface SignInState {
  /** Claude and ChatGPT can connect by signing in. */
  signIn: boolean;
  blocked: Blocked;
  /** An admin can choose a plan; anyone else asks one. */
  isAdmin: boolean;
}

/** The apps that connect by signing in, whose steps wait for the connection. */
function signsIn(view: View, signIn: boolean) {
  return (
    signIn && (view === 'claude' || view === 'chatgpt' || view === 'vscode' || view === 'other')
  );
}

function signInOf(list: ConnectionsList | null): SignInState {
  if (!list) return { signIn: false, blocked: 'off', isAdmin: false };
  const blocked: Blocked =
    list.access === 'trial' ? 'trial' : list.access === 'ended' ? 'ended' : null;
  return { signIn: blocked === null, blocked, isAdmin: list.isAdmin };
}

/**
 * The window's read of the person's connections: whether apps can sign in,
 * and, while an app's sign-in steps are showing, the app that connects. It
 * notes the connections there when the window opens and reads the list every
 * few seconds while it waits; the first new one is the app just connected.
 */
function useConnections(open: boolean, view: View) {
  const [state, setState] = useState<SignInState>({ signIn: true, blocked: null, isAdmin: false });
  const waiting = open && signsIn(view, state.signIn);
  const [justConnected, setJustConnected] = useState<ConnectedAppRow | null>(null);
  // The apps already connected, listed at the top of the window.
  const [connections, setConnections] = useState<ConnectedAppRow[]>([]);
  const known = useRef<Set<string> | null>(null);
  const setConnected = useConnectAiAppsStore((s) => s.setConnected);

  const read = useCallback(
    async (live: () => boolean) => {
      try {
        const list = await fetchConnections();
        if (!live()) return;
        setState(signInOf(list));
        setConnected(list ? list.connections.length : null);
        setConnections(list ? list.connections : []);
        if (!list) return;
        if (known.current === null) {
          known.current = new Set(list.connections.map((c) => c.id));
          return;
        }
        const added = list.connections.find((c) => !known.current!.has(c.id));
        if (added) {
          known.current.add(added.id);
          setJustConnected(added);
        }
      } catch {
        // Offline or a failed read: keep what the window shows, try again.
      }
    },
    [setConnected],
  );

  useEffect(() => {
    if (!open) {
      known.current = null;
      return;
    }
    let live = true;
    // It sets state only once the list has been read, as Settings' card does.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void read(() => live);
    return () => {
      live = false;
    };
  }, [open, read]);

  useEffect(() => {
    if (!open || !waiting) return;
    let live = true;
    const timer = setInterval(() => void read(() => live), POLL_MS);
    return () => {
      live = false;
      clearInterval(timer);
    };
  }, [open, waiting, read]);

  return {
    ...state,
    waiting,
    connections,
    justConnected,
    clearJustConnected: () => setJustConnected(null),
  };
}

/** The free trial or an ended plan: why apps can't sign in, and what to do. */
function PlanNotice({
  blocked,
  isAdmin,
  onClose,
}: {
  blocked: Blocked;
  isAdmin: boolean;
  onClose: () => void;
}) {
  const t = useTranslations('connectAiApps');
  if (blocked !== 'trial' && blocked !== 'ended') return null;
  return (
    <div
      role="note"
      className="flex flex-col gap-1.5 rounded-lg border border-amber-200 bg-amber-50 p-3 text-amber-900 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-300"
    >
      <p className="font-medium">{blocked === 'trial' ? t('trialNote') : t('endedNote')}</p>
      {isAdmin ? (
        <Link
          href="/dashboard/settings/billing"
          onClick={onClose}
          className="self-start text-sm font-semibold underline underline-offset-4"
        >
          {t('choosePlan')}
        </Link>
      ) : (
        <p className="text-sm">{t('askAdmin')}</p>
      )}
    </div>
  );
}

/**
 * A link with ?connect opens the window: =claude, =chatgpt, =cursor, =vscode
 * or =other on that app's steps, any other value on the list. The parameter
 * then leaves the address, so a reload doesn't open it again.
 */
function useOpenFromLink() {
  const params = useSearchParams();
  const pathname = usePathname();
  const router = useRouter();
  const openFor = useConnectAiAppsStore((s) => s.openFor);
  const connect = params.get('connect');
  useEffect(() => {
    if (connect === null) return;
    openFor(isConnectApp(connect) ? connect : null);
    const rest = new URLSearchParams(params.toString());
    rest.delete('connect');
    const query = rest.toString();
    router.replace(query ? `${pathname}?${query}` : pathname, { scroll: false });
  }, [connect, params, pathname, router, openFor]);
}

export function ConnectAiAppsDialog() {
  const open = useConnectAiAppsStore((s) => s.open);
  const startApp = useConnectAiAppsStore((s) => s.startApp);
  const setOpen = useConnectAiAppsStore((s) => s.setOpen);
  const [view, setView] = useState<View>('pick');
  const [waitingSince, setWaitingSince] = useState<number | null>(null);
  useOpenFromLink();
  // The app it opens on, each time it opens.
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (open) setView(startApp ?? 'pick');
  }, [open, startApp]);

  const { signIn, blocked, isAdmin, waiting, connections, justConnected, clearJustConnected } =
    useConnections(open, view);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setWaitingSince(waiting ? Date.now() : null);
  }, [waiting, view]);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (justConnected) setView('connected');
  }, [justConnected]);
  const endpoint = getMcpEndpoint();

  const onOpenChange = (next: boolean) => {
    setOpen(next);
    if (!next) {
      setView('pick');
      clearJustConnected();
    }
  };
  const close = () => onOpenChange(false);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[calc(100dvh-2rem)] gap-4 overflow-y-auto p-5 sm:max-w-xl">
        {view === 'connected' && justConnected ? (
          <ConnectedView
            app={justConnected}
            onAnother={() => {
              clearJustConnected();
              setView('pick');
            }}
            onClose={close}
          />
        ) : view === 'pick' || view === 'connected' ? (
          <AppPicker
            connections={connections}
            signIn={signIn}
            blocked={blocked}
            isAdmin={isAdmin}
            endpoint={endpoint}
            onPick={setView}
            onClose={close}
          />
        ) : (
          <AppSteps
            app={view}
            existing={connections.find((c) => connectAppOf(c) === view)}
            signIn={signIn}
            blocked={blocked}
            isAdmin={isAdmin}
            endpoint={endpoint}
            waiting={
              waitingSince !== null ? (
                <Waiting since={waitingSince} onAgain={() => setWaitingSince(Date.now())} />
              ) : null
            }
            onBack={() => setView('pick')}
            onClose={close}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}

/**
 * While an app's sign-in steps show: the window waits for the person to
 * click Allow in Ansvisor, and after two minutes offers what usually helps.
 */
function Waiting({ since, onAgain }: { since: number; onAgain: () => void }) {
  const t = useTranslations('connectAiApps');
  const [late, setLate] = useState(false);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setLate(false);
    const timer = setTimeout(() => setLate(true), Math.max(0, since + TIPS_AFTER_MS - Date.now()));
    return () => clearTimeout(timer);
  }, [since]);
  if (late) {
    return (
      <section
        role="status"
        aria-live="polite"
        className="flex flex-col gap-2 rounded-lg border bg-card p-3"
      >
        <h3 className="font-semibold">{t('tipsTitle')}</h3>
        <ul className="list-disc space-y-1 ps-5 text-muted-foreground">
          <li>{t.rich('tipAllow', { b: bold })}</li>
          <li>{t('tipWorkspace')}</li>
          <li>{t('tipUseTool')}</li>
        </ul>
        <Button variant="outline" size="sm" className="self-start" onClick={onAgain}>
          {t('keepWaiting')}
        </Button>
      </section>
    );
  }
  return (
    <p
      role="status"
      aria-live="polite"
      className="flex items-center gap-2 rounded-lg border bg-card p-3 text-muted-foreground"
    >
      <Loader2
        aria-hidden
        className="size-4 shrink-0 animate-spin text-emerald-700 dark:text-emerald-400"
      />
      {t('waiting')}
    </p>
  );
}

/** Three things to ask first, plain questions any connected app can answer. */
const FIRST_QUESTIONS = ['firstQuestion1', 'firstQuestion2', 'firstQuestion3'] as const;

function ConnectedView({
  app,
  onAnother,
  onClose,
}: {
  app: ConnectedAppRow;
  onAnother: () => void;
  onClose: () => void;
}) {
  const t = useTranslations('connectAiApps');
  const copy = useCopy();
  const name = app.name ?? t('anApp');
  return (
    <>
      <div className="flex flex-col items-center gap-2 pt-2 text-center">
        <span
          aria-hidden
          className="flex size-12 items-center justify-center rounded-full border border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400"
        >
          <Check className="size-6" />
        </span>
        <DialogTitle className="text-lg font-semibold">
          {t('connectedTitle', { app: name })}
        </DialogTitle>
        <DialogDescription>{t('connectedBody')}</DialogDescription>
      </div>
      <div className="flex items-center gap-3 rounded-xl border p-3">
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="font-semibold">{name}</span>
          <span className="text-xs text-muted-foreground">
            {t('connectedVia', { host: app.host })}
          </span>
        </span>
        <span
          className={cn(
            'shrink-0 rounded-full border px-2 py-0.5 text-[11px] font-medium',
            GREEN_PILL,
          )}
        >
          {canWrite(app) ? t('readWrite') : t('readOnly')}
        </span>
      </div>
      <section className="flex flex-col gap-2">
        <h3 className="text-xs font-semibold">{t('tryAsking')}</h3>
        <ul className="flex flex-col gap-2">
          {FIRST_QUESTIONS.map((key) => (
            <li key={key} className="flex items-center gap-3 rounded-lg border p-2.5 ps-3">
              <span className="flex-1">{t(key)}</span>
              <Button variant="outline" size="sm" onClick={() => copy(t(key))}>
                {t('copy')}
              </Button>
            </li>
          ))}
        </ul>
      </section>
      <div className="flex flex-wrap items-center justify-between gap-3 border-t pt-3 text-sm">
        <button
          type="button"
          onClick={onAnother}
          className="font-medium text-emerald-700 underline-offset-4 hover:underline dark:text-emerald-400"
        >
          {t('connectAnother')}
        </button>
        <div className="flex items-center gap-3">
          <Link
            href={SETTINGS_HREF}
            onClick={onClose}
            className="text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
          >
            {t('manageInSettings')}
          </Link>
          <Button className={GREEN_BUTTON} size="lg" onClick={onClose}>
            {t('done')}
          </Button>
        </div>
      </div>
    </>
  );
}

function useCopy() {
  const t = useTranslations('connectAiApps');
  return async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      toast.success(t('copied'));
    } catch {
      toast.error(t('copyFailed'));
    }
  };
}

const bold = (chunks: React.ReactNode) => (
  <strong className="font-semibold text-foreground">{chunks}</strong>
);

function AppIcon({ app }: { app: AppId }) {
  const Icon = ICONS[app];
  return (
    <span
      aria-hidden
      className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-muted text-foreground"
    >
      <Icon className="size-4" />
    </span>
  );
}

function AddressField({ endpoint }: { endpoint: string }) {
  const t = useTranslations('connectAiApps');
  const copy = useCopy();
  return (
    <div className="flex min-w-0 gap-2">
      <input
        readOnly
        aria-label={t('serverAddress')}
        value={endpoint}
        onFocus={(e) => e.currentTarget.select()}
        className="h-9 min-w-0 flex-1 rounded-lg border bg-background px-3 font-mono text-xs"
      />
      <Button variant="outline" className="h-9" onClick={() => copy(endpoint)}>
        {t('copy')}
      </Button>
    </div>
  );
}

function CodeBlock({ code }: { code: string }) {
  const t = useTranslations('connectAiApps');
  const copy = useCopy();
  return (
    <div className="flex flex-col items-start gap-2">
      <pre className="w-full overflow-x-auto rounded-lg border bg-background p-3 font-mono text-xs leading-relaxed">
        {code}
      </pre>
      <Button variant="outline" size="sm" onClick={() => copy(code)}>
        {t('copy')}
      </Button>
    </div>
  );
}

function Footer({ onClose }: { onClose: () => void }) {
  const t = useTranslations('connectAiApps');
  return (
    <div className="flex items-center justify-between gap-3 border-t pt-3 text-sm">
      <Link
        href={SETTINGS_HREF}
        onClick={onClose}
        className="font-medium text-emerald-700 underline-offset-4 hover:underline dark:text-emerald-400"
      >
        {t('manageInSettings')}
      </Link>
      <a
        href={GUIDE_URL}
        target="_blank"
        rel="noreferrer"
        className="inline-flex items-center gap-1 text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
      >
        {t('guide')}
        <ExternalLink aria-hidden className="size-3" />
      </a>
    </div>
  );
}

function AppPicker({
  connections,
  signIn,
  blocked,
  isAdmin,
  endpoint,
  onPick,
  onClose,
}: {
  /** The apps already connected: listed first, and marked on their rows. */
  connections: ConnectedAppRow[];
  signIn: boolean;
  blocked: Blocked;
  isAdmin: boolean;
  endpoint: string;
  onPick: (app: AppId) => void;
  onClose: () => void;
}) {
  const t = useTranslations('connectAiApps');
  const row = (app: AppId, name: string, sub: string | null, pill: string | null, ok = false) => (
    <li key={app}>
      <button
        type="button"
        data-app={app}
        onClick={() => onPick(app)}
        className="flex min-h-14 w-full items-center gap-3 px-3 py-2.5 text-start outline-none transition-colors hover:bg-muted focus-visible:bg-muted"
      >
        <AppIcon app={app} />
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="text-sm font-semibold">{name}</span>
          {sub && <span className="truncate text-xs text-muted-foreground">{sub}</span>}
        </span>
        {pill && (
          <span
            className={cn(
              'shrink-0 rounded-full border px-2 py-0.5 text-[11px] font-medium',
              ok ? GREEN_PILL : 'bg-muted text-muted-foreground',
            )}
          >
            {pill}
          </span>
        )}
        <ChevronRight aria-hidden className="size-4 shrink-0 text-muted-foreground" />
      </button>
    </li>
  );
  const group = (title: string, rows: React.ReactNode) => (
    <section className="flex flex-col gap-1.5">
      <h3 className="px-0.5 text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">
        {title}
      </h3>
      <ul className="divide-y overflow-hidden rounded-xl border bg-card">{rows}</ul>
    </section>
  );
  const chatPill = signIn ? t('pillSignIn') : t('pillApiKey');
  const connectedKinds = new Set(connections.map(connectAppOf));
  // An app already connected says so on its row, in place of how it connects.
  const pillOf = (app: AppId, pill: string | null, ok = false) =>
    connectedKinds.has(app) ? ([t('pillConnected'), true] as const) : ([pill, ok] as const);
  const kindRow = (app: AppId, name: string, sub: string | null, pill: string | null, ok = false) =>
    row(app, name, sub, ...pillOf(app, pill, ok));

  return (
    <>
      <div className="flex flex-col gap-1.5 pe-8">
        <div className="flex items-center gap-2">
          <DialogTitle className="text-lg font-semibold">{t('title')}</DialogTitle>
          <McpTag />
        </div>
        <DialogDescription>{t('intro')}</DialogDescription>
      </div>
      <PlanNotice blocked={blocked} isAdmin={isAdmin} onClose={onClose} />
      {connections.length > 0 && <ConnectedNow connections={connections} onClose={onClose} />}
      {group(
        signIn ? t('groupChat') : t('groupChatKey'),
        <>
          {kindRow('claude', 'Claude', t('claudeSub'), chatPill, signIn)}
          {kindRow('chatgpt', 'ChatGPT', t('chatgptSub'), signIn ? t('pillSignIn') : null, signIn)}
        </>,
      )}
      {group(
        t('groupEditors'),
        <>
          {kindRow('cursor', 'Cursor', null, t('pillApiKey'))}
          {kindRow('vscode', 'VS Code', null, signIn ? t('pillOneClick') : t('pillApiKey'), signIn)}
        </>,
      )}
      {group(t('groupMore'), kindRow('other', t('otherName'), t('otherSub'), null))}
      <div className="flex flex-col gap-1.5">
        <span className="text-xs font-semibold">{t('serverAddress')}</span>
        <AddressField endpoint={endpoint} />
      </div>
      <Footer onClose={onClose} />
    </>
  );
}

/**
 * The apps this person has connected by signing in, first in the window: each
 * with what it may do and when it was last used, and where to manage them.
 */
function ConnectedNow({
  connections,
  onClose,
}: {
  connections: ConnectedAppRow[];
  onClose: () => void;
}) {
  const t = useTranslations('connectAiApps');
  return (
    <section aria-labelledby="connected-now" className="flex flex-col gap-1.5">
      <div className="flex items-center justify-between gap-3 px-0.5">
        <h3
          id="connected-now"
          className="text-[11px] font-semibold tracking-wider text-muted-foreground uppercase"
        >
          {t('connectedNow')}
        </h3>
        <Link
          href={SETTINGS_HREF}
          onClick={onClose}
          className="text-xs font-medium text-emerald-700 underline-offset-4 hover:underline dark:text-emerald-400"
        >
          {t('manage')}
        </Link>
      </div>
      <ul className="divide-y overflow-hidden rounded-xl border bg-card">
        {connections.map((app) => (
          <li key={app.id} data-connection={app.id} className="flex items-center gap-3 px-3 py-2.5">
            <AppIcon app={connectAppOf(app)} />
            <span className="flex min-w-0 flex-1 flex-col">
              <span className="truncate text-sm font-semibold">{app.name ?? t('anApp')}</span>
              <span className="truncate text-xs text-muted-foreground">
                {app.last_used_at
                  ? t('lastUsed', { date: formatDate(app.last_used_at) })
                  : t('notUsed')}
              </span>
            </span>
            <span
              className={cn(
                'shrink-0 rounded-full border px-2 py-0.5 text-[11px] font-medium',
                GREEN_PILL,
              )}
            >
              {canWrite(app) ? t('readWrite') : t('readOnly')}
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}

export function McpTag() {
  const t = useTranslations('connectAiApps');
  return (
    <span className="rounded border px-1 text-[10px] font-semibold tracking-wide text-muted-foreground">
      {t('mcpTag')}
    </span>
  );
}

function Step({ n, children }: { n: number; children: React.ReactNode }) {
  return (
    <li className="flex gap-3">
      <span
        aria-hidden
        className="flex size-6 shrink-0 items-center justify-center rounded-full bg-muted text-xs font-bold"
      >
        {n}
      </span>
      <div className="flex min-w-0 flex-1 flex-col gap-2 leading-relaxed">{children}</div>
    </li>
  );
}

function Note({ children }: { children: React.ReactNode }) {
  return <p className="text-xs leading-relaxed text-muted-foreground">{children}</p>;
}

function KeyButton({ onClose }: { onClose: () => void }) {
  const t = useTranslations('connectAiApps');
  return (
    <Link
      href={SETTINGS_HREF}
      onClick={onClose}
      className={cn(buttonVariants({ size: 'lg' }), GREEN_BUTTON, 'self-start')}
    >
      {t('createKey')}
    </Link>
  );
}

function AppSteps({
  app,
  existing,
  signIn,
  blocked,
  isAdmin,
  endpoint,
  waiting,
  onBack,
  onClose,
}: {
  app: AppId;
  /** This app's connection, when it is already connected. */
  existing?: ConnectedAppRow;
  signIn: boolean;
  blocked: Blocked;
  isAdmin: boolean;
  endpoint: string;
  /** While its sign-in steps show, the wait for the app to connect. */
  waiting: React.ReactNode;
  onBack: () => void;
  onClose: () => void;
}) {
  const t = useTranslations('connectAiApps');
  const name =
    app === 'claude'
      ? 'Claude'
      : app === 'chatgpt'
        ? 'ChatGPT'
        : app === 'cursor'
          ? 'Cursor'
          : app === 'vscode'
            ? 'VS Code'
            : t('otherName');
  const [claudeTab, setClaudeTab] = useState<'app' | 'code'>('app');
  // VS Code signs in; "Use an API key instead" shows its key setup.
  const [vscodeKey, setVscodeKey] = useState(false);

  return (
    <>
      <div className="flex items-center gap-3 pe-8">
        <Button variant="ghost" size="icon-sm" onClick={onBack} aria-label={t('back')}>
          <ChevronLeft />
        </Button>
        <AppIcon app={app} />
        <DialogTitle className="text-lg font-semibold">
          {app === 'other' ? name : t('connectApp', { app: name })}
        </DialogTitle>
      </div>
      <DialogDescription className="sr-only">{t('intro')}</DialogDescription>
      {existing && (
        <p
          role="note"
          className="flex items-start gap-2 rounded-lg border border-emerald-500/30 bg-emerald-500/10 p-3 text-emerald-800 dark:text-emerald-300"
        >
          <Check aria-hidden className="mt-0.5 size-4 shrink-0" />
          <span>
            {t('alreadyConnected', {
              app: existing.name ?? name,
              access: canWrite(existing) ? t('readWrite') : t('readOnly'),
            })}
          </span>
        </p>
      )}

      {app === 'claude' && signIn && (
        <>
          <div
            role="tablist"
            aria-label="Claude"
            className="flex gap-1 self-start rounded-lg p-1 bg-transparent dark:bg-muted/40"
          >
            {(['app', 'code'] as const).map((tab) => (
              <button
                key={tab}
                type="button"
                role="tab"
                aria-selected={claudeTab === tab}
                onClick={() => setClaudeTab(tab)}
                className={cn(
                  'h-8 rounded-md px-3 text-sm font-medium outline-none focus-visible:ring-2 focus-visible:ring-ring/50',
                  claudeTab === tab ? SEGMENT_ON : SEGMENT_OFF,
                )}
              >
                {tab === 'app' ? t('claudeTabApp') : t('claudeTabCode')}
              </button>
            ))}
          </div>
          {claudeTab === 'app' ? (
            <ol className="flex flex-col gap-4">
              <Step n={1}>
                <span>{t('stepCopyAddress')}</span>
                <AddressField endpoint={endpoint} />
              </Step>
              <Step n={2}>
                <span>{t.rich('claudeStep2', { b: bold })}</span>
                <Note>{t('claudeTeamNote')}</Note>
              </Step>
              <Step n={3}>
                <span>{t.rich('claudeStep3', { b: bold })}</span>
                <Note>{t('chooseAccess', { app: 'Claude' })}</Note>
              </Step>
            </ol>
          ) : (
            <ol className="flex flex-col gap-4">
              <Step n={1}>
                <span>{t('claudeCodeStep1')}</span>
                <CodeBlock code={claudeCodeSignInCommand(endpoint)} />
              </Step>
              <Step n={2}>
                <span>{t.rich('claudeCodeStep2', { b: bold })}</span>
              </Step>
            </ol>
          )}
        </>
      )}

      {app === 'chatgpt' && signIn && (
        <ol className="flex flex-col gap-4">
          <Step n={1}>
            <span>{t('stepCopyAddress')}</span>
            <AddressField endpoint={endpoint} />
          </Step>
          <Step n={2}>
            <span>{t.rich('chatgptStep2', { b: bold })}</span>
            <Note>{t('chatgptPlanNote')}</Note>
          </Step>
          <Step n={3}>
            <span>{t.rich('chatgptStep3', { b: bold })}</span>
            <Note>{t('chooseAccess', { app: 'ChatGPT' })}</Note>
          </Step>
        </ol>
      )}

      {app === 'chatgpt' && !signIn && (
        <>
          <PlanNotice blocked={blocked} isAdmin={isAdmin} onClose={onClose} />
          <Note>{blocked === 'off' ? t('chatgptNeedsSignIn') : t('chatgptNeedsPlan')}</Note>
        </>
      )}

      {app === 'vscode' && signIn && !vscodeKey && (
        <>
          <ol className="flex flex-col gap-4">
            <Step n={1}>
              <span>{t('vscodeInstallStep')}</span>
              <div className="flex flex-wrap items-center gap-3">
                <a
                  href={vscodeInstallLink(endpoint)}
                  className={cn(buttonVariants({ size: 'lg' }), GREEN_BUTTON)}
                >
                  {t('vscodeInstall')}
                </a>
                <a
                  href={vscodeInstallLink(endpoint, true)}
                  className="text-sm font-medium text-emerald-700 underline-offset-4 hover:underline dark:text-emerald-400"
                >
                  {t('vscodeInstallInsiders')}
                </a>
              </div>
              <details className="text-sm">
                <summary className="cursor-pointer font-medium">{t('byHand')}</summary>
                <div className="flex flex-col gap-2 pt-2">
                  <Note>{t.rich('vscodeByHand', { b: bold })}</Note>
                  <CodeBlock code={vscodeSignInSnippet(endpoint)} />
                </div>
              </details>
            </Step>
            <Step n={2}>
              <span>{t.rich('vscodeSignInStep', { b: bold })}</span>
              <Note>{t.rich('vscodeAgentNote', { b: bold })}</Note>
            </Step>
          </ol>
          <button
            type="button"
            onClick={() => setVscodeKey(true)}
            className="self-start text-sm text-muted-foreground underline underline-offset-4 hover:text-foreground"
          >
            {t('useKeyInstead')}
          </button>
        </>
      )}

      {(app === 'cursor' || (app === 'vscode' && (!signIn || vscodeKey))) && (
        <>
          <p className="text-muted-foreground">{t('keyIntro', { app: name })}</p>
          <ol className="flex flex-col gap-4">
            <Step n={1}>
              <span>{t('keyStep1')}</span>
              <KeyButton onClose={onClose} />
            </Step>
            <Step n={2}>
              <span>{t.rich(app === 'cursor' ? 'cursorStep2' : 'vscodeStep2', { b: bold })}</span>
              <CodeBlock
                code={app === 'cursor' ? cursorKeySnippet(endpoint) : vscodeKeySnippet(endpoint)}
              />
            </Step>
            <Step n={3}>
              <span>{t.rich('checkStep', { b: bold })}</span>
            </Step>
          </ol>
        </>
      )}

      {app === 'claude' && !signIn && (
        <>
          {blocked === 'off' ? (
            <Note>{t('keyOnlyNote')}</Note>
          ) : (
            <PlanNotice blocked={blocked} isAdmin={isAdmin} onClose={onClose} />
          )}
          <ol className="flex flex-col gap-4">
            <Step n={1}>
              <span>{t('keyStep1')}</span>
              <KeyButton onClose={onClose} />
            </Step>
            <Step n={2}>
              <span>{t('keySetupInSettings')}</span>
            </Step>
          </ol>
        </>
      )}

      {app === 'other' && (
        <>
          <p className="text-muted-foreground">{t('otherIntro')}</p>
          <div className="grid gap-3">
            {signIn && (
              <section className="flex min-w-0 flex-col gap-2 rounded-xl border p-4">
                <h3 className="font-semibold">{t('otherSignInTitle')}</h3>
                <Note>{t.rich('otherSignInBody', { b: bold })}</Note>
                <AddressField endpoint={endpoint} />
              </section>
            )}
            <section className="flex min-w-0 flex-col gap-2 rounded-xl border p-4">
              <h3 className="font-semibold">{t('otherKeyTitle')}</h3>
              <Note>{t('otherKeyBody')}</Note>
              <KeyButton onClose={onClose} />
            </section>
          </div>
        </>
      )}

      {!(app === 'vscode' && vscodeKey) && waiting}
      <Footer onClose={onClose} />
    </>
  );
}
