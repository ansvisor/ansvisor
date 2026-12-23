import { describe, expect, it } from 'vitest';
import { pickRange, readDatePolicy, sharedWidgets } from './share-policy';
import type { DashboardWidget } from './schema';

const policy = { ranges: ['7d', '30d'] as const, initial: '30d' as const };

describe('the date policy', () => {
  it('reads a stored policy in bar order, and falls back to 30 days only', () => {
    expect(readDatePolicy({ ranges: ['30d', '7d'], initial: '7d', earliest: null })).toEqual({
      ranges: ['7d', '30d'],
      initial: '7d',
    });
    for (const bad of [null, {}, { ranges: ['7d'], initial: '90d' }, { ranges: ['all'] }]) {
      expect(readDatePolicy(bad)).toEqual({ ranges: ['30d'], initial: '30d' });
    }
  });

  it('gives the viewer only a range the link allows', () => {
    const p = { ranges: [...policy.ranges], initial: policy.initial };
    expect(pickRange(p, '7d')).toBe('7d');
    expect(pickRange(p, '12m')).toBe('30d');
    expect(pickRange(p, ['7d'])).toBe('30d');
    expect(pickRange(p, undefined)).toBe('30d');
  });

  it('holds a widget’s own range to the link’s limit', () => {
    const p = { ranges: [...policy.ranges], initial: policy.initial };
    const kpi = (filters?: object) =>
      ({
        id: 'k',
        type: 'kpi',
        x: 0,
        y: 0,
        w: 4,
        h: 2,
        settings: { metric: 'visibility', ...(filters ? { filters } : {}) },
      }) as DashboardWidget;
    const [follows, allowed, outside, noRange] = sharedWidgets(
      [kpi(), kpi({ range: '7d' }), kpi({ range: '12m' }), kpi({ region: 'us' })],
      p,
      '7d',
    );
    expect(follows.settings).toEqual({ metric: 'visibility' });
    expect(allowed.settings).toMatchObject({ filters: { range: '7d' } });
    expect(outside.settings).toMatchObject({ filters: { range: '7d' } });
    expect(noRange.settings).toMatchObject({ filters: { region: 'us', range: '7d' } });
  });
});
