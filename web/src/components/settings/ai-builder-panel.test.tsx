import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '../../../messages/en.json';
import { AI_BUILDERS, aiBuilder, isFromBuilder } from '@/config/ai-builders';
import { AiBuilderPanel } from './ai-builder-panel';

vi.mock('sonner', () => ({ toast: { error: vi.fn(), success: vi.fn() } }));
vi.mock('@/i18n/navigation', () => ({
  Link: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

const writeText = vi.fn(async () => {});
let container: HTMLDivElement;
let root: Root;
/** What /api/oauth/connections answers: null while app sign-in is off. */
let connections: object | null;

beforeEach(() => {
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
  connections = { connections: [], access: 'ok', isAdmin: true };
  writeText.mockClear();
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) =>
      url === '/api/oauth/connections'
        ? new Response(JSON.stringify(connections ?? {}), { status: connections ? 200 : 404 })
        : new Response(`prompt at ${url}`),
    ),
  );
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

const render = (key: string, cloud = true) =>
  act(async () =>
    root.render(
      <NextIntlClientProvider locale="en" messages={messages}>
        <AiBuilderPanel builder={aiBuilder(key)!} cloud={cloud} />
      </NextIntlClientProvider>,
    ),
  );
const buttons = (text: string) =>
  [...container.querySelectorAll('button')].filter((b) => b.textContent === text);

describe('AiBuilderPanel', () => {
  it('shows each builder its own steps and plans', async () => {
    await render('lovable');
    expect(container.textContent).toContain('Connectors › Add custom › MCP server');
    expect(container.textContent).toContain('Choose OAuth, then click Add & authorize');
    expect(container.textContent).toContain('Plan in LovableAll plans');
    expect(container.textContent).toContain('Plan in AnsvisorAny paid plan');
    await render('bolt');
    expect(container.textContent).toContain('Plan in BoltPro plan or higher');
    await render('v0');
    expect(container.textContent).toContain('Choose OAuth and finish');
    await render('replit');
    expect(container.textContent).toContain('Click Test & save');
    expect(container.textContent).toContain('Plan in ReplitPlan not stated');
  });

  it('leaves Ansvisor’s plan out on a self-hosted server', async () => {
    await render('lovable', false);
    expect(container.textContent).not.toContain('Plan in Ansvisor');
  });

  it('copies the address and the builder’s prompt', async () => {
    await render('base44');
    const [address, prompt] = buttons('Copy');
    await act(async () => address.click());
    expect(writeText).toHaveBeenLastCalledWith(expect.stringMatching(/\/api\/mcp$/));
    await act(async () => prompt.click());
    expect(writeText).toHaveBeenLastCalledWith('prompt at /ai-search-kit/base44.txt');
  });

  it('says Connected only when the person connected this builder', async () => {
    connections = { connections: [{ host: 'claude.ai', name: 'Claude' }], access: 'ok' };
    await render('lovable');
    expect(container.textContent).not.toContain('Connected');
    connections = { connections: [{ host: 'api.lovable.dev', name: 'x' }], access: 'ok' };
    await act(async () => window.dispatchEvent(new Event('focus')));
    expect(container.textContent).toContain('Connected');
  });

  it('says a trial needs a plan, and keeps the free prompt', async () => {
    connections = { connections: [], access: 'trial', isAdmin: true };
    await render('lovable');
    expect(container.textContent).toContain('Connecting an app needs a paid plan');
    expect(container.querySelector('a[href="/dashboard/settings/billing"]')).not.toBeNull();
    expect(container.textContent).toContain('Start without connecting');
  });

  it('shows only the prompt while app sign-in is off', async () => {
    connections = null;
    await render('lovable');
    expect(container.querySelector('ol')).toBeNull();
    expect(buttons('Copy')).toHaveLength(1);
  });
});

describe('isFromBuilder', () => {
  it('takes the builder’s site and its subdomains, never a lookalike', () => {
    const lovable = aiBuilder('lovable')!;
    expect(isFromBuilder(lovable, { host: 'lovable.dev' })).toBe(true);
    expect(isFromBuilder(lovable, { host: 'notlovable.dev' })).toBe(false);
    expect(isFromBuilder(lovable, { host: 'lovable.dev.example.com' })).toBe(false);
    expect(AI_BUILDERS).toHaveLength(5);
  });
});
