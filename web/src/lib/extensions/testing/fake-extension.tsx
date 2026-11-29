import { Box } from 'lucide-react';
import type { Extension, ServerExtension } from '../types';
import type { ChatTool } from '@/lib/chat/registry/define-tool';

/**
 * A made-up extension for tests only: one of everything the contract
 * provides, so each slot, the menu and the reserved route can be checked with
 * a non-empty registry (and the contract type-checks with one).
 */
export const FAKE_EXTENSION_ID = 'demo-ext';

export const FAKE_MESSAGES = {
  menu: 'Demo item',
  tab: 'Demo tab',
  link: 'Demo link',
};

export const fakeExtension = {
  id: FAKE_EXTENSION_ID,
  messages: FAKE_MESSAGES,
  menu: [
    {
      labelKey: 'menu',
      icon: Box,
      path: 'home',
      section: 'analytics',
      minPlan: 'growth',
      roles: ['admin', 'manager'],
    },
  ],
  pages: [
    {
      path: 'home',
      component: ({ rest }) => <p data-testid="demo-page">Demo page {rest.join('/')}</p>,
    },
    {
      path: 'admins',
      roles: ['admin'],
      component: () => <p data-testid="demo-page">Demo admins page</p>,
    },
  ],
  slots: {
    'prompts.tracked.rowMenu': [
      {
        id: 'row',
        component: ({ promptId }) => <span data-testid="demo-row">Demo row {promptId}</span>,
      },
    ],
    'content.opportunities.itemActions': [
      {
        id: 'item',
        component: ({ opportunityId }) => (
          <span data-testid="demo-item">Demo item {opportunityId}</span>
        ),
      },
    ],
    'prompts.positions.tabs': [
      {
        id: 'panel',
        labelKey: 'tab',
        component: ({ promptId }) => <div data-testid="demo-panel">Demo panel {promptId}</div>,
      },
    ],
  },
  visibilityTabs: [{ id: 'link', labelKey: 'link', path: 'home' }],
} satisfies Extension;

export const fakeRegistry: readonly Extension[] = [fakeExtension];

export const fakeServerExtension: ServerExtension = {
  id: FAKE_EXTENSION_ID,
  chatTools: [{ name: 'demo_tool' } as unknown as ChatTool],
};

/** The bundle a client test renders with: the app's, plus the fake's strings. */
export function withFakeMessages<M extends object>(messages: M): M & { extensions: object } {
  return { ...messages, extensions: { [FAKE_EXTENSION_ID]: FAKE_MESSAGES } };
}
