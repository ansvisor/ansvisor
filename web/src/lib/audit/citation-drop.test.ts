import { describe, expect, it } from 'vitest';
import { citationDropOf } from './citation-drop';

const drop = {
  previousAuditId: 'a1',
  changedAfter: '2026-12-03T10:00:00Z',
  auditId: 'a2',
  changedBy: '2026-12-10T10:00:00Z',
  days: 14,
  before: 18,
  after: 6,
};

describe('citationDropOf', () => {
  it('keeps a whole drop', () => {
    expect(citationDropOf(drop)).toEqual(drop);
  });

  it('drops anything missing a field or of the wrong shape', () => {
    expect(citationDropOf(null)).toBeNull();
    expect(citationDropOf('x')).toBeNull();
    expect(citationDropOf({ ...drop, auditId: '' })).toBeNull();
    expect(citationDropOf({ ...drop, before: '18' })).toBeNull();
    expect(citationDropOf({ ...drop, days: undefined })).toBeNull();
  });
});
