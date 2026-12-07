import { describe, expect, it } from 'vitest';
import { nextPanelSize, sheetSizeKey, sheetSizeOf, sheetWidth } from './sheet-size';

describe('sheet sizes', () => {
  it('reads a stored size, compact for anything else', () => {
    expect(sheetSizeOf('wide')).toBe('wide');
    expect(sheetSizeOf('full')).toBe('full');
    expect(sheetSizeOf(null)).toBe('compact');
    expect(sheetSizeOf('huge')).toBe('compact');
  });

  it('keeps a panel own width when compact, and widens it otherwise', () => {
    expect(sheetWidth('action', 'compact')).toBeNull();
    expect(sheetWidth('positions', 'wide')).toBe('min(1040px, calc(100vw - 240px))');
    expect(sheetWidth('opportunity', 'full')).toBe('calc(100vw - 240px)');
    // On a 1440px window Full screen is 1200px, so Wide must stay narrower than that.
    expect(sheetWidth('opportunity', 'wide')).toBe('min(1040px, calc(100vw - 240px))');
  });

  it('remembers each panel apart', () => {
    expect(sheetSizeKey('action')).not.toBe(sheetSizeKey('positions'));
  });

  it('goes back to the size before when Full screen is clicked again', () => {
    expect(nextPanelSize('full', 'full', 'wide')).toBe('wide');
    expect(nextPanelSize('compact', 'full', 'compact')).toBe('full');
  });
});
