// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { notificationChanges } from './notification-changes';

/** What a save changed in a person's e-mail choices, for the activity log (#3891). */

const row = (kind: string, frequency: string, brand_id: string | null = null) => ({
  kind,
  frequency,
  brand_id,
});

describe('notificationChanges', () => {
  it('says which e-mails were turned on, off or sent at another pace', () => {
    expect(
      notificationChanges(
        [row('daily_pulse', 'daily'), row('traffic_digest', 'weekly')],
        [row('daily_pulse', 'weekly'), row('traffic_digest', 'off'), row('change_alerts', 'on')],
      ),
    ).toEqual({
      on: ['change_alerts'],
      off: ['traffic_digest'],
      changed: ['daily_pulse'],
      brands: 0,
    });
  });

  it('compares a first save with the defaults the page showed', () => {
    expect(notificationChanges([], [row('ai_usage', 'on'), row('daily_pulse', 'off')])).toBeNull();
    expect(notificationChanges([], [row('ai_usage', 'off')])).toMatchObject({ off: ['ai_usage'] });
  });

  it('counts the brands whose own choice changed', () => {
    const before = [row('daily_pulse', 'daily'), row('daily_pulse', 'off', 'b1')];
    expect(notificationChanges(before, before)).toBeNull();
    expect(
      notificationChanges(before, [
        row('daily_pulse', 'daily'),
        row('daily_pulse', 'weekly', 'b1'),
        row('daily_pulse', 'off', 'b2'),
      ]),
    ).toEqual({ on: [], off: [], changed: ['daily_pulse'], brands: 2 });
  });
});
