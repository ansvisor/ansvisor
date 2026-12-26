import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '../../../messages/en.json';
import type { TargetPrompts, TargetPromptsRead } from '@/lib/actions/audit-target-prompts';
import { emptyHeaders } from '@/lib/a11y-checks';

const { getAuditTargetPrompts, trackSuggestionForPage, aimPromptAtPage } = vi.hoisted(() => ({
  getAuditTargetPrompts: vi.fn(),
  trackSuggestionForPage: vi.fn(),
  aimPromptAtPage: vi.fn(),
}));
vi.mock('@/lib/actions/audit-target-prompts', () => ({
  getAuditTargetPrompts,
  trackSuggestionForPage,
  aimPromptAtPage,
}));
vi.mock('@/i18n/navigation', () => ({
  Link: ({ children, ...props }: React.ComponentProps<'a'>) => <a {...props}>{children}</a>,
}));
const { openUpgrade, locked } = vi.hoisted(() => ({
  openUpgrade: vi.fn(),
  locked: { value: false },
}));
vi.mock('@/components/providers/upgrade-gate', () => ({
  useUpgradeGate: () => ({
    guard: (fn: () => void, opts?: { action?: string }) => () =>
      locked.value ? openUpgrade(opts?.action) : fn(),
    isLocked: locked.value,
    openUpgrade,
  }),
}));
const role = vi.hoisted(() => ({ canManage: true }));
vi.mock('@/hooks/use-user-role', () => ({ useUserRole: () => role }));
const { toast } = vi.hoisted(() => ({
  toast: { error: vi.fn(), info: vi.fn(), success: vi.fn(), warning: vi.fn() },
}));
vi.mock('sonner', () => ({ toast }));

const { TargetPromptsSection } = await import('./target-prompts');

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

/**
 * A Site Audit page's Target prompts (Action Center plan, PR 6): the tracked
 * prompts aimed at the page and whether it answers them, suggested prompts
 * that fit it with Track, and Aim at this page.
 */

const AUDIT = 'a1';
const BRAND = 'b1';

const targets = (over: Partial<TargetPrompts> = {}): TargetPrompts => ({
  pageUrl: 'https://shop.example/running-shoes',
  siteType: 'ecommerce',
  answerRead: true,
  aimed: [
    {
      promptId: 'p1',
      text: 'best running shoes for beginners',
      source: 'linked',
      answer: 'yes',
      spot: { kind: 'heading', level: 2, heading: 'Shoes for beginners' },
      missing: [],
      visibility: { mentioned: 2, answers: 5 },
    },
    {
      promptId: 'p2',
      text: 'running shoes for wide feet',
      source: 'matched',
      answer: 'partly',
      spot: null,
      missing: ['wide', 'feet'],
      visibility: { mentioned: 0, answers: 0 },
    },
    {
      promptId: 'p3',
      text: 'trail shoes waterproof',
      source: 'matched',
      answer: 'no',
      spot: null,
      missing: [],
      visibility: { mentioned: 0, answers: 4 },
    },
  ],
  aimedTotal: 3,
  visibilityDays: 7,
  suggested: [
    {
      suggestionId: 's1',
      text: 'cushioned running shoes for long runs',
      reason: { kind: 'category', label: 'Running shoes' },
      demand: 'high' as const,
    },
    {
      suggestionId: 's2',
      text: 'how to choose running shoes',
      reason: { kind: 'heading', level: 2, heading: 'How to choose' },
      demand: null,
    },
  ],
  suggestedTotal: 2,
  trackedTotal: 8,
  others: [{ id: 'p9', text: 'running shoes on sale' }],
  ...over,
});

const ok = (over: Partial<TargetPrompts> = {}): TargetPromptsRead => ({
  ok: true,
  targetPrompts: targets(over),
});

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  vi.clearAllMocks();
  role.canManage = true;
  locked.value = false;
  getAuditTargetPrompts.mockResolvedValue(ok());
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

async function render() {
  await act(async () => {
    root.render(
      <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
        <TargetPromptsSection auditId={AUDIT} brandId={BRAND} />
      </NextIntlClientProvider>,
    );
  });
}

async function click(el: Element) {
  await act(async () => {
    el.dispatchEvent(new MouseEvent('click', { bubbles: true }));
  });
}

/** A table's rows as their cells' visible text (each (i)'s hidden copy left out). */
function rows(table: Element) {
  return [...table.querySelectorAll('tbody tr')].map((tr) =>
    [...tr.querySelectorAll('td')].map((td) => {
      const copy = td.cloneNode(true) as Element;
      copy.querySelectorAll('.sr-only, [hidden]').forEach((el) => el.remove());
      return copy.textContent?.trim();
    }),
  );
}

const tables = () => [...container.querySelectorAll('table')];
const button = (name: string) =>
  [...container.querySelectorAll('button')].find((b) => b.textContent?.trim() === name);
const copy = messages.audit.targetPrompts;

describe('TargetPromptsSection', () => {
  it('reads the audit’s own target prompts', async () => {
    await render();
    expect(getAuditTargetPrompts).toHaveBeenCalledExactlyOnceWith(AUDIT);
  });

  it('shows each aimed prompt, whether the page answers it, where, and its visibility', async () => {
    await render();
    const [aimed] = tables();
    expect(rows(aimed)).toEqual([
      [
        'best running shoes for beginnersLinked to this page',
        'Yes · H2 “Shoes for beginners”',
        '2/5',
      ],
      [
        'running shoes for wide feetClosest page to its words',
        'PartlyMissing: wide, feetHow to answer it',
        'No answers yet',
      ],
      [
        'trail shoes waterproofClosest page to its words',
        'No · not on the pageHow to answer it',
        '0/4',
      ],
    ]);
    const link = aimed.querySelector('a');
    expect(link?.getAttribute('href')).toBe('/dashboard/prompts/p1');
    // The store's own advice behind How to answer it.
    expect(aimed.textContent).toContain(copy.fix.ecommerce);
  });

  it('shows suggestions with why the page fits them and their Demand level', async () => {
    await render();
    const [, suggested] = tables();
    expect(rows(suggested)).toEqual([
      [
        'cushioned running shoes for long runs',
        'Catalog category “Running shoes”',
        'High',
        'Track',
      ],
      ['how to choose running shoes', 'Heading “How to choose”', '—', 'Track'],
    ]);
  });

  it('tracks a suggestion for this page, says so and reads the lists again', async () => {
    trackSuggestionForPage.mockResolvedValue({ promptId: 'p7' });
    await render();
    await click(container.querySelectorAll('tbody')[1].querySelector('button')!);
    expect(trackSuggestionForPage).toHaveBeenCalledExactlyOnceWith(
      BRAND,
      AUDIT,
      's1',
      expect.objectContaining({ platforms: expect.any(Array) }),
    );
    expect(toast.success).toHaveBeenCalledWith('Tracked and linked to this page.');
    expect(getAuditTargetPrompts).toHaveBeenCalledTimes(2);
  });

  it('says when a tracked suggestion waits for a spot, or couldn’t be linked', async () => {
    trackSuggestionForPage.mockResolvedValueOnce({ promptId: 'p7', waiting: true });
    await render();
    await click(container.querySelectorAll('tbody')[1].querySelector('button')!);
    expect(toast.info).toHaveBeenCalledWith(copy.suggested.trackedWaiting);

    trackSuggestionForPage.mockResolvedValueOnce({ promptId: 'p8', notLinked: true });
    await click(container.querySelectorAll('tbody')[1].querySelector('button')!);
    expect(toast.warning).toHaveBeenCalledWith(copy.suggested.trackedNotLinked);
  });

  it('says why Track failed, in the refusal’s words', async () => {
    trackSuggestionForPage.mockResolvedValue({ error: 'Prompt limit reached' });
    await render();
    await click(container.querySelectorAll('tbody')[1].querySelector('button')!);
    expect(toast.error).toHaveBeenCalledWith(copy.suggested.trackFailed, {
      description: 'Prompt limit reached',
    });
    expect(getAuditTargetPrompts).toHaveBeenCalledTimes(1);
  });

  it('asks for a plan before Track when the workspace is read-only', async () => {
    locked.value = true;
    await render();
    await click(container.querySelectorAll('tbody')[1].querySelector('button')!);
    expect(openUpgrade).toHaveBeenCalledWith(messages.readOnly.actions.trackPrompts);
    expect(trackSuggestionForPage).not.toHaveBeenCalled();
  });

  it('aims another tracked prompt at the page', async () => {
    aimPromptAtPage.mockResolvedValue({ ok: true });
    await render();
    await click(button(copy.aim.button)!);
    expect(button(copy.aim.aim)?.disabled).toBe(true);
    await click(container.querySelector(`[aria-label="${copy.aim.placeholder}"]`)!);
    const option = [...document.querySelectorAll<HTMLElement>('[role="option"]')].find(
      (o) => o.textContent === 'running shoes on sale',
    )!;
    await act(async () => {
      option.dispatchEvent(new MouseEvent('mousemove', { bubbles: true }));
    });
    await click(option);
    await click(button(copy.aim.aim)!);
    expect(aimPromptAtPage).toHaveBeenCalledExactlyOnceWith(BRAND, AUDIT, 'p9');
    expect(toast.success).toHaveBeenCalledWith(copy.aim.done);
    expect(button(copy.aim.aim)).toBeUndefined();
    expect(getAuditTargetPrompts).toHaveBeenCalledTimes(2);
  });

  it('leaves Track and Aim at this page out for someone who can only read', async () => {
    role.canManage = false;
    await render();
    expect(button(copy.aim.button)).toBeUndefined();
    expect(container.querySelectorAll('tbody')[1].querySelector('button')).toBeNull();
    expect(rows(tables()[1])[0]).toEqual([
      'cushioned running shoes for long runs',
      'Catalog category “Running shoes”',
      'High',
      '',
    ]);
    // The Track column keeps its name with no Track buttons in it (#3780).
    expect(emptyHeaders(container)).toEqual([]);
  });

  it('asks to audit again when the audit kept no outline of the page', async () => {
    getAuditTargetPrompts.mockResolvedValue(
      ok({
        answerRead: false,
        aimed: targets().aimed.map((row) => ({ ...row, answer: null, spot: null, missing: [] })),
      }),
    );
    await render();
    const [aimed] = tables();
    expect(rows(aimed).map((row) => row[1])).toEqual([
      copy.answer.unknown,
      copy.answer.unknown,
      copy.answer.unknown,
    ]);
    expect(aimed.textContent).not.toContain(copy.fix.label);
  });

  it('shows the rest of the suggestions on Show more', async () => {
    const suggested = Array.from({ length: 7 }, (_, i) => ({
      suggestionId: `s${i}`,
      text: `prompt ${i}`,
      reason: { kind: 'title' as const },
      demand: 'medium' as const,
    }));
    getAuditTargetPrompts.mockResolvedValue(ok({ suggested, suggestedTotal: 7 }));
    await render();
    expect(rows(tables()[1])).toHaveLength(5);
    await click(button('Show 2 more')!);
    expect(rows(tables()[1])).toHaveLength(7);
    expect(button('Show less')).toBeDefined();
  });

  it('says how many more prompts are aimed at the page than it lists', async () => {
    getAuditTargetPrompts.mockResolvedValue(ok({ aimedTotal: 33 }));
    await render();
    expect(container.textContent).toContain('30 more prompts are aimed at this page.');
  });

  describe.each([
    ['ecommerce', 'ecommerce'],
    ['b2b', 'b2b'],
    ['b2c', 'b2c'],
    ['app', 'app'],
    [null, 'neutral'],
  ] as const)('a %s site', (siteType, kind) => {
    it('reads its own copy when nothing is aimed at the page yet', async () => {
      getAuditTargetPrompts.mockResolvedValue(ok({ siteType, aimed: [], aimedTotal: 0 }));
      await render();
      expect(container.textContent).toContain(copy.empty.none[kind]);
      expect(container.textContent).toContain(copy.info[kind]);
    });

    it('reads its own copy when no prompt is tracked yet', async () => {
      getAuditTargetPrompts.mockResolvedValue(
        ok({ siteType, aimed: [], aimedTotal: 0, trackedTotal: 0, others: [] }),
      );
      await render();
      expect(container.textContent).toContain(copy.empty.noTracked[kind]);
      expect(button(copy.aim.button)).toBeUndefined();
    });
  });

  it('points to Prompt Suggestions when no suggestion fits the page', async () => {
    getAuditTargetPrompts.mockResolvedValue(ok({ suggested: [], suggestedTotal: 0 }));
    await render();
    expect(container.textContent).toContain(copy.suggested.empty);
    const link = [...container.querySelectorAll('a')].find(
      (a) => a.textContent === copy.suggested.open,
    );
    expect(link?.getAttribute('href')).toBe('/dashboard/prompts/suggestions');
  });

  it('says when the lists couldn’t load, and reads them again on Retry', async () => {
    getAuditTargetPrompts.mockResolvedValueOnce({
      ok: false,
      failure: 'failed',
      retryable: true,
    });
    await render();
    expect(container.textContent).toContain(copy.loadFailed);
    expect(tables()).toHaveLength(0);
    await click(button(copy.retry)!);
    expect(getAuditTargetPrompts).toHaveBeenCalledTimes(2);
    expect(tables()).toHaveLength(2);
  });
});
