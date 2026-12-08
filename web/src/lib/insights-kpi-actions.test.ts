import { describe, expect, it } from 'vitest';
import { actionsHrefForKpi, CARD_ACTION_KPI, countOpenActionsByKpi } from './insights-kpi-actions';
import { isKpiKey as isActionKpiKey } from '@/lib/kpis/registry';
import { isKpiKey as isCardKey } from '@/lib/insights-kpi-pins';

describe('countOpenActionsByKpi', () => {
  it('counts open actions under each KPI they serve', () => {
    expect(
      countOpenActionsByKpi([
        { status: 'new', kpi_keys: ['ai_visibility', 'citations'] },
        { status: 'in_progress', kpi_keys: ['ai_visibility'] },
        { status: 'on_hold', kpi_keys: ['mentions'] },
      ]),
    ).toEqual({ ai_visibility: 2, citations: 1, mentions: 1 });
  });

  it('leaves out completed and dismissed actions, as the Open filter does', () => {
    expect(
      countOpenActionsByKpi([
        { status: 'completed', kpi_keys: ['ai_visibility'] },
        { status: 'dismissed', kpi_keys: ['ai_visibility'] },
      ]),
    ).toEqual({});
  });

  it('skips unknown keys and counts a repeated key once', () => {
    expect(
      countOpenActionsByKpi([
        { status: 'new', kpi_keys: ['ai_visibility', 'ai_visibility', 'not_a_kpi'] },
        { status: 'new', kpi_keys: null },
      ]),
    ).toEqual({ ai_visibility: 1 });
  });
});

describe('CARD_ACTION_KPI', () => {
  it('links real cards to real KPIs only', () => {
    for (const [card, kpi] of Object.entries(CARD_ACTION_KPI)) {
      expect(isCardKey(card)).toBe(true);
      expect(isActionKpiKey(kpi!)).toBe(true);
    }
  });

  it('leaves the cards without a KPI of their own unlinked', () => {
    expect(CARD_ACTION_KPI.coverage).toBeUndefined();
    expect(CARD_ACTION_KPI.trackedPrompts).toBeUndefined();
  });
});

describe('actionsHrefForKpi', () => {
  it('opens the Actions list on the KPI', () => {
    expect(actionsHrefForKpi('share_of_voice')).toBe(
      '/dashboard/action-center/actions?kpi=share_of_voice',
    );
  });
});
