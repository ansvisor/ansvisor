import { act, type ComponentProps } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import messages from '../../../messages/en.json';
import { OpportunityFlowTip } from './opportunity-flow-tip';

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

function render(props: ComponentProps<typeof OpportunityFlowTip>) {
  act(() =>
    root.render(
      <NextIntlClientProvider locale="en" messages={messages}>
        <OpportunityFlowTip {...props} />
      </NextIntlClientProvider>,
    ),
  );
}

const button = () => container.querySelector<HTMLButtonElement>('[data-slot="info-tip"]')!;
const text = () => container.querySelector('[data-slot="info-tip-text"]')!.textContent;

describe('OpportunityFlowTip', () => {
  it('is an (i) saying how opportunities arrive while new ones still do', () => {
    render({ state: null, resetsOn: 'Dec 1', canManage: true });
    expect(button().getAttribute('aria-label')).toBe('How new opportunities arrive');
    expect(text()).toBe(
      'Opportunities are generated automatically as your tracking data comes in.',
    );
  });

  it('says every need is covered, and what brings more', () => {
    render({ state: 'allCovered', resetsOn: 'Dec 1', canManage: true });
    expect(text()).toContain('Every need you track already has an opportunity');
    expect(text()).toContain('add prompts for new questions');
    expect(text()).toContain('+ New');
    expect(text()).not.toContain('<prompts>');
  });

  it('leaves + New out for people who cannot use it', () => {
    render({ state: 'allCovered', resetsOn: '', canManage: false });
    expect(text()).not.toContain('+ New');
    expect(text()).toContain('prompts for new questions are added');
  });

  it('says when a used-up quota renews, in amber', () => {
    render({ state: 'limit', resetsOn: 'Dec 1', canManage: true });
    expect(text()).toBe(
      "This month's new opportunities are used up. Nightly runs add more again from Dec 1.",
    );
    expect(button().className).toContain('text-amber-600');
  });

  it('reads without a renewal date', () => {
    render({ state: 'limit', resetsOn: '', canManage: true });
    expect(text()).toContain('when your plan renews');
  });
});
