import { describe, expect, it } from 'vitest';
import { actionHref, actionSources } from './queue';

describe('actionSources', () => {
  it('reads Lost from a Recover action, and the page from the kind it sent', () => {
    expect(actionSources({ category: 'recover', kind: 'recover_lost_citations' })).toEqual([
      'lost',
    ]);
    expect(actionSources({ category: 'growth', kind: 'content_draft' })).toEqual(['content_plan']);
    expect(actionSources({ category: 'growth', kind: 'content_opportunity' })).toEqual([
      'opportunities',
    ]);
    expect(actionSources({ category: 'growth', kind: 'topic_opportunity' })).toEqual([
      'opportunities',
    ]);
    expect(actionSources({ category: 'fix', kind: 'audit_page' })).toEqual(['site_audit']);
  });

  it('names both where there are two, and none for the nightly check’s own', () => {
    expect(actionSources({ category: 'recover', kind: 'audit_page' })).toEqual([
      'lost',
      'site_audit',
    ]);
    expect(actionSources({ category: 'compete', kind: 'close_citation_gap' })).toEqual([]);
  });
});

it('opens an action in the Actions list’s drawer', () => {
  expect(actionHref('a b')).toBe('/dashboard/action-center/actions?action=a%20b');
});
