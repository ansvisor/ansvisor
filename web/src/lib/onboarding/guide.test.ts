import { describe, expect, it } from 'vitest';
import { GUIDE_STEPS, onStepPage, placeCard, stepAfter, stepBefore } from './guide';

it('walks its steps in order, both ways', () => {
  expect(stepBefore(GUIDE_STEPS[0])).toBeNull();
  expect(stepAfter('find')).toBe('pick');
  expect(stepBefore('pick')).toBe('find');
  expect(stepAfter(GUIDE_STEPS[GUIDE_STEPS.length - 1])).toBeNull();
});

it('knows its pages: Prompts alone opens on Tracked', () => {
  expect(onStepPage('tracked', '/dashboard/prompts')).toBe(true);
  expect(onStepPage('find', '/dashboard/prompts')).toBe(false);
  expect(onStepPage('visibility', '/dashboard/insights')).toBe(true);
});

describe('placeCard', () => {
  const card = { width: 320, height: 160 };
  const view = { width: 1200, height: 800 };
  it('goes under what it points at', () => {
    expect(placeCard({ left: 100, top: 100, width: 80, height: 30 }, card, view)).toEqual({
      left: 100,
      top: 144,
    });
  });
  it('goes over it at the foot of the window, and stays inside its side', () => {
    expect(placeCard({ left: 1100, top: 700, width: 80, height: 30 }, card, view)).toEqual({
      left: 868,
      top: 526,
    });
  });
  it('goes to its left when it is as tall as the window', () => {
    expect(placeCard({ left: 600, top: 20, width: 500, height: 760 }, card, view)).toEqual({
      left: 266,
      top: 20,
    });
  });

  it('goes beside the left menu, whichever side it is on', () => {
    const menu = { left: 10, top: 500, width: 220, height: 140 };
    expect(placeCard(menu, card, view, true)).toEqual({ left: 244, top: 500 });
    expect(placeCard({ ...menu, left: 970 }, card, view, true)).toEqual({ left: 636, top: 500 });
  });

  it('stays in the window when what it points at is scrolled out of it', () => {
    for (const top of [-900, 1900]) {
      const at = placeCard({ left: 100, top, width: 80, height: 30 }, card, view);
      expect(at.top).toBeGreaterThanOrEqual(0);
      expect(at.top + card.height).toBeLessThanOrEqual(view.height);
    }
  });
});
