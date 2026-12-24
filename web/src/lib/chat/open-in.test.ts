// @vitest-environment node
import { describe, expect, it } from 'vitest';
import {
  DEFAULT_OPEN_IN,
  OPEN_IN_CHOICES,
  appModeOf,
  appModeOfPath,
  openInOf,
  startModeOf,
} from './open-in';

/**
 * Settings › Appearance › Open Ansvisor in (00572): the choice, the mode an
 * address is in, and the mode a sign-in opens.
 */

describe('openInOf and appModeOf', () => {
  it('read a saved choice, Last used for none or an unknown one', () => {
    expect(openInOf('chat')).toBe('chat');
    expect(openInOf('last')).toBe('last');
    expect(openInOf('workspace')).toBe('workspace');
    expect(openInOf(null)).toBe('last');
    expect(openInOf('home')).toBe('last');
  });

  it('lists Last used, the default, first, then Workspace and Chat', () => {
    expect(OPEN_IN_CHOICES).toEqual(['last', 'workspace', 'chat']);
    expect(DEFAULT_OPEN_IN).toBe('last');
  });

  it('read a saved mode, null for none', () => {
    expect(appModeOf('chat')).toBe('chat');
    expect(appModeOf('workspace')).toBe('workspace');
    expect(appModeOf(null)).toBeNull();
    expect(appModeOf('last')).toBeNull();
  });
});

describe('appModeOfPath', () => {
  it('is Chat on Chat’s addresses, Workspace on the areas’, none on Settings’', () => {
    expect(appModeOfPath('/dashboard/chat')).toBe('chat');
    expect(appModeOfPath('/dashboard/chat/c1')).toBe('chat');
    expect(appModeOfPath('/dashboard')).toBe('workspace');
    expect(appModeOfPath('/dashboard/insights')).toBe('workspace');
    expect(appModeOfPath('/dashboard/chatter')).toBe('workspace');
    expect(appModeOfPath('/dashboard/settings')).toBeNull();
    expect(appModeOfPath('/dashboard/settings/appearance')).toBeNull();
    expect(appModeOfPath('/sign-in')).toBeNull();
  });
});

describe('startModeOf', () => {
  it('opens the mode chosen, Chat only while it is on the menu', () => {
    expect(startModeOf({ openIn: 'chat', lastMode: null, chatOnMenu: true })).toBe('chat');
    expect(startModeOf({ openIn: 'chat', lastMode: null, chatOnMenu: false })).toBe('workspace');
    expect(startModeOf({ openIn: 'workspace', lastMode: 'chat', chatOnMenu: true })).toBe(
      'workspace',
    );
  });

  it('opens the mode used last for Last used, Workspace before there is one', () => {
    expect(startModeOf({ openIn: 'last', lastMode: 'chat', chatOnMenu: true })).toBe('chat');
    expect(startModeOf({ openIn: 'last', lastMode: 'workspace', chatOnMenu: true })).toBe(
      'workspace',
    );
    expect(startModeOf({ openIn: 'last', lastMode: null, chatOnMenu: true })).toBe('workspace');
    expect(startModeOf({ openIn: 'last', lastMode: 'chat', chatOnMenu: false })).toBe('workspace');
  });
});
