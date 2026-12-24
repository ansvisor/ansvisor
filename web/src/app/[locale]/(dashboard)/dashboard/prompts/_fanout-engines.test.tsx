import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '../../../../../../messages/en.json';
import type { FanoutEngineCoverage } from '@/lib/actions/fanout';
import { FanoutEngineNotices, FanoutEngineStrip, isSilentEngine } from './_fanout-engines';

// No engine tracked today always shares its searches: Copilot and Perplexity
// did until Ansvisor stopped tracking them on 2026-11-06
// (config/fanout-platforms.ts). The silent-engine view stays for the next
// one, so the two stand in for it here.
vi.mock('@/config/fanout-platforms', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/config/fanout-platforms')>();
  const sharing = ['copilot-web', 'perplexity-web'];
  return {
    ...actual,
    FANOUT_SHARING_PLATFORMS: sharing,
    fanoutSharing: (platform: string) =>
      sharing.includes(platform) ? 'shares' : actual.fanoutSharing(platform),
  };
});

(
  globalThis as typeof globalThis & {
    IS_REACT_ACT_ENVIRONMENT: boolean;
  }
).IS_REACT_ACT_ENVIRONMENT = true;

const engine = (over: Partial<FanoutEngineCoverage>): FanoutEngineCoverage => ({
  platform: 'copilot-web',
  answers: 100,
  answersWithFanout: 21,
  subQueries: 706,
  lastFanoutAt: null,
  ...over,
});

// Copilot shares; Perplexity usually does but went silent after Sep 29;
// ChatGPT's are sampled on some days (none in this window); Google's engines
// don't share.
const engines = [
  engine({}),
  engine({
    platform: 'perplexity-web',
    answersWithFanout: 0,
    subQueries: 0,
    lastFanoutAt: '2026-09-29T05:12:00Z',
  }),
  engine({ platform: 'chatgpt-web', answersWithFanout: 0, subQueries: 0 }),
  engine({ platform: 'google-aio', answersWithFanout: 0, subQueries: 0 }),
  engine({ platform: 'gemini-web', answersWithFanout: 0, subQueries: 0 }),
];

let container: HTMLDivElement;
let root: Root;

function render(node: React.ReactNode) {
  act(() => {
    root.render(
      <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
        {node}
      </NextIntlClientProvider>,
    );
  });
}

beforeEach(() => {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

describe('FanoutEngineStrip', () => {
  it("shows each engine's share, when a silent one last shared, and the ones that never share", () => {
    const onSelect = vi.fn();
    render(
      <FanoutEngineStrip
        engines={engines}
        totalSubQueries={706}
        selected={null}
        onSelect={onSelect}
      />,
    );

    const buttons = [...container.querySelectorAll('button[aria-pressed]')].map(
      (b) => b.textContent,
    );
    expect(buttons).toEqual([
      'All engines706',
      'Bing AI Mode21% of answers · 706',
      'Perplexitynone since Sep 29',
      // Sampled: an ordinary engine, neither flagged nor "not shared".
      'ChatGPT0% of answers · 0',
    ]);
    // Never-sharing engines are labels, not filters.
    expect(container.textContent).not.toContain('ChatGPT · not shared');
    expect(container.textContent).toContain('Google AI Overviews · not shared');
    expect(container.textContent).toContain('Gemini · not shared');

    act(() => container.querySelectorAll('button')[2].click());
    expect(onSelect).toHaveBeenCalledWith('perplexity-web');
  });

  it('puts the engines that never share last, with an ⓘ whose tooltip says why', async () => {
    render(
      <FanoutEngineStrip
        engines={engines}
        totalSubQueries={706}
        selected={null}
        onSelect={vi.fn()}
      />,
    );
    const group = container.querySelector<HTMLElement>('[data-not-shared]')!;
    expect(group.textContent).toContain('Google AI Overviews · not shared');
    expect(group.textContent).toContain('Gemini · not shared');
    expect(container.querySelector('[role="group"]')!.lastElementChild).toBe(group);
    const note =
      "Google AI Overviews and Gemini don't come with the searches behind their answers, so they can't appear here.";
    const info = group.querySelector<HTMLButtonElement>(
      'button[aria-label="Why these engines aren\'t listed"]',
    )!;
    // Screen readers read the note as the ⓘ's description.
    expect(document.getElementById(info.getAttribute('aria-describedby')!)!.textContent).toBe(note);
    // No longer a line of its own under the chips.
    render(<FanoutEngineNotices engines={engines} />);
    expect(container.textContent).not.toContain("don't come with the searches");
    render(
      <FanoutEngineStrip
        engines={engines}
        totalSubQueries={706}
        selected={null}
        onSelect={vi.fn()}
      />,
    );
    await act(async () => {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true }));
      container.querySelector<HTMLButtonElement>('[data-not-shared] button')!.focus();
    });
    await act(async () => new Promise((resolve) => setTimeout(resolve, 300)));
    expect(document.querySelector('[data-slot="tooltip-content"]')!.textContent).toBe(note);
  });

  it('lets ChatGPT filter a window that holds its sampled searches', () => {
    render(
      <FanoutEngineStrip
        engines={[engine({ platform: 'chatgpt-web', answersWithFanout: 12, subQueries: 30 })]}
        totalSubQueries={30}
        selected={null}
        onSelect={vi.fn()}
      />,
    );
    const buttons = [...container.querySelectorAll('button')].map((b) => b.textContent);
    expect(buttons).toEqual(['All engines30', 'ChatGPT12% of answers · 30']);
    // No engine that never shares: no ⓘ about them.
    expect(container.querySelector('[data-not-shared]')).toBeNull();
  });

  it('clears the filter when the picked engine is clicked again', () => {
    const onSelect = vi.fn();
    render(
      <FanoutEngineStrip
        engines={engines}
        totalSubQueries={706}
        selected="copilot-web"
        onSelect={onSelect}
      />,
    );
    act(() => container.querySelectorAll('button')[1].click());
    expect(onSelect).toHaveBeenCalledWith(null);
  });
});

describe('FanoutEngineNotices', () => {
  it('explains a silent engine; the engines that never share say so in their chips’ ⓘ', () => {
    render(<FanoutEngineNotices engines={engines} />);
    expect(container.textContent).toContain(
      'Perplexity usually shares the searches behind its answers, but none arrived since Sep 29.',
    );
    expect(container.textContent).not.toContain('Google AI Overviews');
    expect(container.textContent).not.toContain('ChatGPT');
  });

  it('says nothing once every sharing engine shares again', () => {
    render(<FanoutEngineNotices engines={[engine({})]} />);
    expect(container.textContent).toBe('');
    render(<FanoutEngineNotices engines={[engine({}), engines[3], engines[4]]} />);
    expect(container.textContent).toBe('');
  });
});

describe('isSilentEngine', () => {
  it('is only an engine that shares searches, answered, and shared none', () => {
    expect(isSilentEngine(engines[1])).toBe(true);
    expect(isSilentEngine(engines[0])).toBe(false);
    // ChatGPT's searches are sampled on some days, so its none is no outage.
    expect(isSilentEngine(engines[2])).toBe(false);
    expect(isSilentEngine(engines[3])).toBe(false);
    // Four answers with none is chance, not an outage.
    expect(
      isSilentEngine(engine({ platform: 'perplexity-web', answers: 4, answersWithFanout: 0 })),
    ).toBe(false);
  });
});
