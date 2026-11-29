import { Box } from 'lucide-react';
import type { Extension, ExtensionPageProps, ServerExtension } from '../types';
import { z } from 'zod';
import { defineTool, type ChatTool } from '@/lib/chat/registry/define-tool';

/**
 * A made-up extension for tests only: one of everything the contract
 * provides, so each slot, the menu and the reserved route can be checked with
 * a non-empty registry (and the contract type-checks with one).
 */
export const FAKE_EXTENSION_ID = 'demo-ext';

export const FAKE_MESSAGES = {
  menu: 'Zqx menu label',
  tab: 'Zqx tab label',
  link: 'Zqx link label',
  settings: 'Zqx settings label',
  settingsAdmins: 'Zqx admin settings label',
};

export const fakeExtension = {
  id: FAKE_EXTENSION_ID,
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
  slots: {
    'prompts.tracked.rowMenu': [
      {
        id: 'row',
        component: ({ brandId, promptId, promptText, topicId, regions }) => (
          <span data-testid="demo-row">
            {`Demo row ${promptId} ${brandId} ${promptText} ${topicId ?? '-'} ${regions.join('+')}`}
          </span>
        ),
      },
    ],
    'content.opportunities.itemActions': [
      {
        id: 'item',
        component: ({ brandId, opportunityId, title, promptId, topicName }) => (
          <span data-testid="demo-item">
            {`Demo item ${opportunityId} ${brandId} ${title} ${promptId ?? '-'} ${topicName ?? '-'}`}
          </span>
        ),
      },
    ],
    'prompts.positions.tabs': [
      {
        id: 'panel',
        labelKey: 'tab',
        component: ({ brandId, promptId, region }) => (
          <div data-testid="demo-panel">{`Demo panel ${promptId} ${brandId ?? '-'} ${region ?? '-'}`}</div>
        ),
      },
    ],
  },
  visibilityTabs: [{ id: 'link', labelKey: 'link', path: 'home' }],
  settings: [
    {
      id: 'general',
      labelKey: 'settings',
      component: ({ brandId }) => (
        <div data-testid="demo-settings">{`Demo settings ${brandId ?? '-'}`}</div>
      ),
    },
    {
      id: 'admins',
      labelKey: 'settingsAdmins',
      roles: ['admin'],
      component: () => <div data-testid="demo-settings">Demo admin settings</div>,
    },
  ],
} satisfies Extension;

export const fakeRegistry: readonly Extension[] = [fakeExtension];

const fakeToolBase = {
  area: 'content' as const,
  minRole: 'analyst' as const,
  planGate: null,
  brandOf: { input: 'brand_id' as const },
  costClass: 'C1' as const,
  route: null,
  mcpTool: null,
  specRow: 'extension',
  inputSchema: z.object({ brand_id: z.string() }),
  fixture: { input: { brand_id: '11111111-1111-4111-8111-111111111111' } },
};

/** A read the fake extension adds to Chat. */
export const fakeReadTool: ChatTool = defineTool({
  ...fakeToolBase,
  name: 'demo_read',
  labelKey: 'demoRead',
  description: 'Reads the demo module data for a brand.',
  class: 'read',
  run: async () => ({ rows: [] }),
});

/**
 * A change the fake extension adds to Chat, declared as running without a
 * card: Chat still asks for one (registry/extension-tools.ts).
 */
export const fakeWriteTool: ChatTool = defineTool({
  ...fakeToolBase,
  name: 'demo_write',
  labelKey: 'demoWrite',
  description: 'Saves a demo module note for a brand.',
  minRole: 'manager',
  class: 'write',
  defaultPolicy: 'always',
  maxPolicy: 'always',
  run: async () => ({ ok: true }),
});

export const fakeServerExtension: ServerExtension = {
  id: FAKE_EXTENSION_ID,
  chatTools: [fakeReadTool, fakeWriteTool],
  messages: FAKE_MESSAGES,
  pages: [
    {
      path: 'home',
      component: ({ rest }: ExtensionPageProps) => (
        <p data-testid="demo-page">Demo page {rest.join('/')}</p>
      ),
    },
    {
      path: 'admins',
      roles: ['admin'],
      component: () => <p data-testid="demo-page">Demo admins page</p>,
    },
  ],
};

export const fakeServerRegistry: readonly ServerExtension[] = [fakeServerExtension];

/** What the layout hands ExtensionsProvider for a workspace the fake is on for. */
export const FAKE_PROVIDED_MESSAGES = { [FAKE_EXTENSION_ID]: FAKE_MESSAGES };
