import { describe, expect, it } from 'vitest';
import { acceptedOnCreate } from './accepted.js';

describe('acceptedOnCreate', () => {
  it('records the person and the time', () => {
    const now = new Date('2026-12-18T10:00:00Z');
    expect(acceptedOnCreate('user-1', now)).toEqual({
      accepted_at: '2026-12-18T10:00:00.000Z',
      accepted_by: 'user-1',
    });
  });

  it('sets nothing without a person', () => {
    expect(acceptedOnCreate(null)).toEqual({});
    expect(acceptedOnCreate(undefined)).toEqual({});
  });
});
