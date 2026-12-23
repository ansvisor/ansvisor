import { describe, expect, it } from 'vitest';
import {
  extendedPitchExpiry,
  staffPitchActions,
  staffPitchDeletesAt,
  staffPitchState,
  type StaffPitch,
} from './staff-pitches';

/** The staff card's rules for a pitch project (00677, mockup G). */

const NOW = new Date('2026-12-23T12:00:00Z');
const pitch = (over: Partial<StaffPitch> = {}): StaffPitch => ({
  id: 'p1',
  brandId: 'b1',
  brandName: 'Northwind',
  domain: 'northwind.example',
  startedAt: '2026-12-20T12:00:00Z',
  expiresAt: '2026-12-27T12:00:00Z',
  extendedAt: null,
  endedAt: null,
  endedBy: null,
  convertedAt: null,
  deletedAt: null,
  ...over,
});

describe('staff pitch rules', () => {
  it('reads its state: running, ended at or past its end, converted, deleted', () => {
    expect(staffPitchState(pitch(), NOW)).toBe('running');
    expect(staffPitchState(pitch({ expiresAt: '2026-12-23T12:00:00Z' }), NOW)).toBe('ended');
    expect(staffPitchState(pitch({ endedAt: '2026-12-22T00:00:00Z' }), NOW)).toBe('ended');
    expect(staffPitchState(pitch({ convertedAt: '2026-12-22T00:00:00Z' }), NOW)).toBe('converted');
    expect(
      staffPitchState(pitch({ convertedAt: 'x', deletedAt: '2026-12-22T00:00:00Z' }), NOW),
    ).toBe('deleted');
  });

  it('extends from its end, or from now once it has ended', () => {
    expect(extendedPitchExpiry('2026-12-27T12:00:00Z', NOW).toISOString()).toBe(
      '2027-01-03T12:00:00.000Z',
    );
    expect(extendedPitchExpiry('2026-12-10T12:00:00Z', NOW).toISOString()).toBe(
      '2026-12-30T12:00:00.000Z',
    );
  });

  it('deletes 14 days after its end', () => {
    expect(staffPitchDeletesAt(pitch()).toISOString()).toBe('2027-01-10T12:00:00.000Z');
  });

  it('offers extend once, end while running, delete while open', () => {
    expect(staffPitchActions(pitch(), NOW)).toEqual({ extend: true, end: true, delete: true });
    expect(staffPitchActions(pitch({ extendedAt: '2026-12-21T00:00:00Z' }), NOW).extend).toBe(
      false,
    );
    expect(staffPitchActions(pitch({ endedAt: '2026-12-22T00:00:00Z' }), NOW)).toEqual({
      extend: true,
      end: false,
      delete: true,
    });
    expect(staffPitchActions(pitch({ convertedAt: '2026-12-22T00:00:00Z' }), NOW)).toEqual({
      extend: false,
      end: false,
      delete: false,
    });
    expect(staffPitchActions(pitch({ brandId: null }), NOW).delete).toBe(false);
  });
});
