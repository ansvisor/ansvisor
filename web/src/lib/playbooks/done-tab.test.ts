import { beforeEach, describe, expect, it } from 'vitest';
import { PLAYBOOK_DONE_KEY, isPlaybookDone, orderTabs, rememberPlaybookDone } from './done-tab';

beforeEach(() => localStorage.clear());

describe('a finished playbook’s tab', () => {
  it('is noted per brand, and taken back when a step opens again', () => {
    expect(isPlaybookDone('b1')).toBe(false);
    rememberPlaybookDone('b1', true);
    rememberPlaybookDone('b2', true);
    expect(isPlaybookDone('b1')).toBe(true);
    rememberPlaybookDone('b1', false);
    expect(isPlaybookDone('b1')).toBe(false);
    expect(JSON.parse(localStorage.getItem(PLAYBOOK_DONE_KEY)!)).toEqual(['b2']);
    expect(isPlaybookDone(null)).toBe(false);
  });

  it('reads a broken note as nothing done', () => {
    localStorage.setItem(PLAYBOOK_DONE_KEY, '{oops');
    expect(isPlaybookDone('b1')).toBe(false);
  });

  it('goes to the end of the tabs once done', () => {
    const tabs = [{ key: 'playbook' }, { key: 'today' }, { key: 'history' }];
    expect(orderTabs(tabs, false).map((t) => t.key)).toEqual(['playbook', 'today', 'history']);
    expect(orderTabs(tabs, true).map((t) => t.key)).toEqual(['today', 'history', 'playbook']);
  });
});
