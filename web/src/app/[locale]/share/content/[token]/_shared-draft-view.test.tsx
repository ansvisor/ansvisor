import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import messages from '../../../../../../messages/en.json';
import { SharedDraftView } from './_shared-draft-view';

/**
 * A shared draft as the client answers it (00606): approve it, or ask for
 * changes, which needs a comment; an optional name, never an e-mail; the
 * answer sent through the token and shown back; a refusal said plainly.
 */

const answerSharedDraft = vi.hoisted(() => vi.fn());
vi.mock('@/lib/actions/content-share-answer', () => ({ answerSharedDraft }));

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

const t = messages.contentApproval.public;
const TOKEN = 'A'.repeat(32);
let root: Root;
let container: HTMLDivElement;

beforeEach(() => {
  answerSharedDraft.mockResolvedValue({
    ok: true,
    answer: { decision: 'approved', createdAt: '2026-12-10T09:00:00Z' },
  });
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.clearAllMocks();
});

async function render(props: Partial<Parameters<typeof SharedDraftView>[0]> = {}) {
  await act(async () => {
    root.render(
      <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
        <SharedDraftView
          token={TOKEN}
          title="Winter guide"
          html="<h2>Pick a coat</h2>"
          expiresAt="2026-12-31T00:00:00Z"
          answer={null}
          branding={null}
          {...props}
        />
      </NextIntlClientProvider>,
    );
  });
}

function button(label: string) {
  const found = [...container.querySelectorAll('button')].find(
    (b) => b.textContent?.trim() === label,
  );
  if (!found) throw new Error(`No button ${label}`);
  return found;
}

async function type(selector: string, value: string) {
  const field = container.querySelector(selector) as HTMLTextAreaElement | HTMLInputElement;
  const proto =
    field instanceof HTMLTextAreaElement
      ? HTMLTextAreaElement.prototype
      : HTMLInputElement.prototype;
  await act(async () => {
    Object.getOwnPropertyDescriptor(proto, 'value')!.set!.call(field, value);
    field.dispatchEvent(new Event('input', { bubbles: true }));
  });
}

describe('SharedDraftView', () => {
  it('shows the draft, and asks for no e-mail', async () => {
    await render();
    expect(container.querySelector('h1')?.textContent).toBe('Winter guide');
    expect(container.querySelector('article h2')?.textContent).toBe('Pick a coat');
    expect(container.textContent).toContain(t.intro);
    await act(async () => button(t.approve).click());
    expect(container.querySelector('input[type="email"]')).toBeNull();
    expect(container.querySelectorAll('input')).toHaveLength(1);
    expect(container.textContent).toContain(t.nameHint);
  });

  it('approves through the token, with a name, and shows the answer back', async () => {
    await render();
    await act(async () => button(t.approve).click());
    await type('#shared-draft-name', 'Ada');
    await act(async () => button(t.send).click());
    expect(answerSharedDraft).toHaveBeenCalledWith(TOKEN, {
      decision: 'approved',
      comment: '',
      name: 'Ada',
    });
    expect(container.querySelector('[data-testid="shared-draft-answer"]')?.textContent).toContain(
      t.sentApproved,
    );
  });

  it('needs a comment to ask for changes', async () => {
    answerSharedDraft.mockResolvedValue({
      ok: true,
      answer: { decision: 'changes_requested', createdAt: '2026-12-10T09:00:00Z' },
    });
    await render();
    await act(async () => button(t.requestChanges).click());
    expect(button(t.send).disabled).toBe(true);
    await type('#shared-draft-comment', 'Shorten the intro.');
    expect(button(t.send).disabled).toBe(false);
    await act(async () => button(t.send).click());
    expect(answerSharedDraft).toHaveBeenCalledWith(TOKEN, {
      decision: 'changes_requested',
      comment: 'Shorten the intro.',
      name: '',
    });
    expect(container.textContent).toContain(t.sentChanges);
  });

  it('shows the last answer given through the link', async () => {
    await render({ answer: { decision: 'approved', createdAt: '2026-12-09T10:00:00Z' } });
    const shown = container.querySelector('[data-testid="shared-draft-answer"]')?.textContent;
    expect(shown).toContain('You approved this draft on');
    expect(shown).toContain(t.answerAgain);
  });

  it('says why an answer wasn’t taken', async () => {
    answerSharedDraft.mockResolvedValue({ ok: false, failure: 'rateLimited' });
    await render();
    await act(async () => button(t.approve).click());
    await act(async () => button(t.send).click());
    expect(container.querySelector('[role="alert"]')?.textContent).toBe(t.failedRateLimited);
    expect(container.querySelector('[data-testid="shared-draft-answer"]')).toBeNull();
  });

  it('wears the agency’s white label when it has one', async () => {
    await render({
      branding: {
        companyName: 'North Agency',
        accentColor: null,
        footerText: 'Prepared by North Agency',
        logo: null,
        clientLogo: null,
      },
    });
    expect(container.textContent).toContain(t.introFrom.replace('{company}', 'North Agency'));
    expect(container.textContent).toContain('Prepared by North Agency');
    expect(container.textContent).not.toContain(t.byAnsvisor);
  });
});
