import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '../../../../../../../messages/en.json';
import { parseFirstTimes, type FirstTimesRead } from '@/lib/first-times';
import { FirstTimesCard, useFirstTimes } from './_first-times';

(
  globalThis as typeof globalThis & {
    IS_REACT_ACT_ENVIRONMENT: boolean;
  }
).IS_REACT_ACT_ENVIRONMENT = true;

const state = vi.hoisted(() => ({
  hideCard: vi.fn(),
  showCard: vi.fn(),
  canManage: true,
  planId: 'growth',
  toast: vi.fn(),
}));
vi.mock('@/lib/actions/user-brand-state', () => ({
  hideCard: state.hideCard,
  showCard: state.showCard,
}));
vi.mock('@/lib/visibility-reads', () => ({ getFirstTimes: vi.fn() }));
vi.mock('./_traffic-setup-dialog', () => ({
  TrafficSetupDialog: ({ open }: { open: boolean }) => (open ? <div>SETUP</div> : null),
}));
vi.mock('@/hooks/use-user-role', () => ({
  useUserRole: () => ({ canManage: state.canManage, canAdmin: state.canManage }),
}));
vi.mock('@/components/providers/plan-provider', () => ({
  usePlanContext: () => ({ planId: state.planId, isCloud: true }),
}));
vi.mock('sonner', () => ({ toast: { error: state.toast } }));
vi.mock('@/i18n/navigation', () => ({
  Link: ({ href, children, className }: React.ComponentProps<'a'>) => (
    <a href={href} className={className}>
      {children}
    </a>
  ),
}));

const BRAND = '11111111-1111-4111-8111-111111111111';
const DAY = 24 * 60 * 60 * 1000;
const NOW = Date.parse('2026-12-20T12:00:00Z');
const ago = (days: number) => new Date(NOW - days * DAY).toISOString();
let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  vi.useFakeTimers({ now: NOW, toFake: ['Date'] });
  window.localStorage.clear();
  state.hideCard.mockReset().mockResolvedValue({ ok: true });
  state.showCard.mockReset().mockResolvedValue({ ok: true });
  state.toast.mockReset();
  state.canManage = true;
  state.planId = 'growth';
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.useRealTimers();
});

const MENTION = {
  at: ago(8),
  proof: {
    result_id: 'r1',
    prompt_id: 'p1',
    prompt: 'Best office coffee?',
    platform: 'chatgpt-web',
    position: 2,
    of: 3,
    quote: 'Try **Brewline** for the office',
    quote_start: true,
    quote_end: true,
  },
};
const read = (
  since: string,
  first: Record<string, unknown> = {},
  over: Record<string, unknown> = {},
): FirstTimesRead => ({
  times: parseFirstTimes({ since, bots_connected: true, visits_connected: true, first, ...over }),
  closed: false,
  open: false,
});

const reload = vi.fn();
function show(value: FirstTimesRead | null, createdAt: string, more: object = {}) {
  return act(async () => {
    root.render(
      <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
        <FirstTimesCard
          brandId={BRAND}
          brandName="Brewline"
          createdAt={createdAt}
          state={{ read: value, failed: false, reload }}
          {...more}
        />
      </NextIntlClientProvider>,
    );
  });
}
const step = (kind: string) => container.querySelector<HTMLElement>(`[data-step="${kind}"]`)!;
const button = (name: string) =>
  [...document.querySelectorAll('button')].find(
    (b) => (b.getAttribute('aria-label') ?? b.textContent) === name,
  )!;
const click = (el: HTMLElement) => act(async () => el.click());

describe('FirstTimesCard', () => {
  it('shows each reached step with its day and fact, and the next thing for the rest', async () => {
    await show(read(ago(8), { mention: MENTION }), ago(8));
    expect(container.textContent).toContain('AI has started to name you');
    expect(container.textContent).toContain(
      '1 of 4 firsts reached · Tracking began on December 12',
    );
    expect(step('mention').dataset.state).toBe('done');
    expect(step('mention').textContent).toContain('December 12');
    expect(step('mention').textContent).toContain('on the first day of tracking');
    expect(step('mention').textContent).toContain(
      'ChatGPT named you when asked Best office coffee?',
    );
    expect(step('citation').textContent).toContain('Not yet');
    expect(step('citation').querySelector('a')?.getAttribute('href')).toBe('/dashboard/citations');
  });

  it('says a source isn’t connected, and sets the visits up in place', async () => {
    await show(read(ago(2), {}, { bots_connected: false, visits_connected: false }), ago(2));
    expect(step('bot').textContent).toContain('Not connected');
    expect(step('visit').textContent).toContain('Not connected');
    await click(button('Install'));
    expect(container.textContent).toContain('SETUP');
  });

  it('leaves the connect buttons out for someone who can’t connect', async () => {
    state.canManage = false;
    await show(read(ago(2), {}, { bots_connected: false, visits_connected: false }), ago(2));
    expect(step('bot').querySelector('a, button')).toBeNull();
    expect(step('visit').querySelector('a, button')).toBeNull();
  });

  it('says the AI bot report comes with Growth on a plan without it', async () => {
    state.planId = 'starter';
    await show(read(ago(2), {}, { bots_connected: false }), ago(2));
    expect(step('bot').dataset.state).toBe('locked');
    expect(step('bot').textContent).toContain('It comes with the Growth plan.');
  });

  it('says answers are arriving while the first run goes on', async () => {
    await show(read(ago(0)), ago(0), { arriving: true });
    expect(container.textContent).toContain('Tracking began today');
    expect(step('mention').textContent).toContain('Answers arriving');
  });

  it('opens the proof, with the name marked and the way to the answer', async () => {
    await show(read(ago(8), { mention: MENTION }), ago(8));
    await click(button('First mention: open the proof'));
    expect(document.querySelector('mark')?.textContent).toBe('Brewline');
    expect(document.body.textContent).toContain('2 of 3 brands named');
    expect(document.querySelector('a[href="/dashboard/insights/r1"]')?.textContent).toBe(
      'Open answer',
    );
  });

  it('keeps the proof of a deleted prompt’s answer, without a link to it', async () => {
    // What the read leaves out once the answer is gone.
    const proof = { ...MENTION.proof, result_id: undefined, prompt_id: undefined };
    await show(read(ago(8), { mention: { ...MENTION, proof } }), ago(8));
    await click(button('First mention: open the proof'));
    expect(document.querySelector('a[href^="/dashboard/insights/"]')).toBeNull();
    expect(document.body.textContent).toContain('prompt was deleted');
  });

  it('is one line for an older brand, opened with Show and kept so', async () => {
    window.localStorage.setItem(`ansvisor:first-times:${BRAND}`, 'line');
    await show(read(ago(90), { mention: MENTION }), ago(90));
    expect(container.textContent).toContain('Your first times in AI · 1/4 · Next: First AI bot');
    await click(button('Show'));
    expect(state.hideCard).toHaveBeenCalledWith(BRAND, 'first-times-open', null);
    expect(container.querySelector('[data-first-times="card"]')).not.toBeNull();
    await click(button('Hide the card'));
    expect(state.showCard).toHaveBeenCalledWith(BRAND, 'first-times-open');
    expect(container.querySelector('[data-first-times="line"]')).not.toBeNull();
  });

  it('folds a young brand’s card, and goes back when that doesn’t save', async () => {
    state.hideCard.mockResolvedValue({ ok: false });
    await show(read(ago(2)), ago(2));
    await click(button('Hide the card'));
    expect(state.hideCard).toHaveBeenCalledWith(BRAND, 'first-times-closed', null);
    expect(container.querySelector('[data-first-times="card"]')).not.toBeNull();
    expect(state.toast).toHaveBeenCalled();
  });

  it('takes no room once all four are a week old', async () => {
    const at = { at: ago(60) };
    await show(read(ago(90), { bot: at, mention: at, citation: at, visit: at }), ago(90));
    expect(container.innerHTML).toBe('');
  });

  it('keeps its room while it reads, and says a failed read as such', async () => {
    await show(null, ago(2));
    expect(container.querySelector('[data-first-times="loading"]')).not.toBeNull();
    await show(null, ago(2), { state: { read: null, failed: true, reload } });
    expect(container.textContent).toContain("Couldn't load your first times in AI");
    expect(container.textContent).not.toContain('Not yet');
  });

  it('never pushes an older brand’s page down with a late answer', async () => {
    await show(null, ago(90));
    expect(container.innerHTML).toBe('');
    await show(read(ago(90), { mention: MENTION }), ago(90));
    expect(container.innerHTML).toBe('');
  });
});

describe('useFirstTimes', () => {
  function Probe(props: { isDemo?: boolean; running: boolean; readTimes: never }) {
    const { read: value, failed } = useFirstTimes(
      BRAND,
      props.isDemo,
      props.running,
      props.readTimes,
    );
    return <>{failed ? 'failed' : value ? 'read' : 'reading'}</>;
  }
  const probe = (props: { isDemo?: boolean; running: boolean; readTimes: unknown }) =>
    act(async () => root.render(<Probe {...(props as Parameters<typeof Probe>[0])} />));

  it('reads again once a run ends, and keeps what it read when that fails', async () => {
    const readTimes = vi
      .fn()
      .mockResolvedValueOnce(read(ago(1)))
      .mockRejectedValue(new Error('x'));
    await probe({ running: true, readTimes });
    expect(container.textContent).toBe('read');
    await probe({ running: false, readTimes });
    expect(readTimes).toHaveBeenCalledTimes(2);
    expect(container.textContent).toBe('read');
  });

  it('reads nothing for the demo brand', async () => {
    const readTimes = vi.fn();
    await probe({ isDemo: true, running: false, readTimes });
    expect(readTimes).not.toHaveBeenCalled();
  });
});
