import { describe, expect, it } from 'vitest';
import type { PromptSuggestion } from '@/lib/actions/prompt-suggestions';
import {
  LOCKED_PREVIEW_READABLE,
  lockSuggestions,
  lockedPlaceholder,
  namesCompetitor,
} from './locked-preview';

const row = (n: number, over: Partial<PromptSuggestion> = {}): PromptSuggestion => ({
  id: `s${String(n).padStart(2, '0')}`,
  brandId: 'b1',
  suggestedText: `secret prompt number ${n}`,
  topicName: `secret topic ${n}`,
  topicId: `t${n}`,
  reason: `secret reason ${n}`,
  estVolume: 900,
  relevance: 0.8,
  source: 'llm',
  sourceData: null,
  funnelStage: null,
  keywordImportId: null,
  status: 'new',
  generatedAt: '2026-12-20T08:00:00.000Z',
  expiresAt: '2027-01-20T08:00:00.000Z',
  ...over,
});

const gsc = (n: number, impressions: number) =>
  row(n, {
    source: 'gsc',
    sourceData: { query: `secret query ${n}`, impressions } as PromptSuggestion['sourceData'],
  });

const lock = (list: PromptSuggestion[], competitorNames: string[] = []) =>
  lockSuggestions(list, { maxPrompts: 50, competitorNames });

describe('lockSuggestions (#3810)', () => {
  it('keeps the first rows as they are and locks the rest', () => {
    const { suggestions, lockedPreview } = lock(Array.from({ length: 8 }, (_, i) => row(i + 1)));
    expect(suggestions).toHaveLength(8);
    expect(suggestions.slice(0, LOCKED_PREVIEW_READABLE).map((s) => s.suggestedText)).toEqual([
      'secret prompt number 1',
      'secret prompt number 2',
      'secret prompt number 3',
    ]);
    expect(suggestions.slice(0, 3).every((s) => !s.locked)).toBe(true);
    expect(suggestions.slice(3).every((s) => s.locked === true)).toBe(true);
    expect(lockedPreview).toEqual({
      count: 5,
      maxPrompts: 50,
      bofu: 0,
      googleDemand: 0,
      namesRival: 0,
    });
  });

  it('never lets a locked row’s text, topic, reason or source details out', () => {
    const list = [
      ...Array.from({ length: 3 }, (_, i) => row(i + 1)),
      gsc(4, 1200),
      row(5, { source: 'catalog', sourceData: { category: 'secret category' } as never }),
      row(6, { funnelStage: 'choose', keywordImportId: 'k1' }),
    ];
    const { suggestions } = lock(list, ['Rival']);
    const shipped = JSON.stringify(suggestions.slice(3));
    expect(shipped).not.toMatch(/secret/);
    expect(shipped).not.toContain('1200');
    const locked = suggestions[5];
    expect(locked).toMatchObject({
      id: 's06',
      funnelStage: 'choose',
      locked: true,
      topicName: null,
      reason: null,
      sourceData: null,
      estVolume: null,
      relevance: null,
    });
    expect(locked.suggestedText).toBe(lockedPlaceholder(2));
  });

  it('counts BOFU, Google demand and rivals over the locked rows only', () => {
    const list = [
      row(1, { funnelStage: 'choose', suggestedText: 'best Acme alternative' }),
      gsc(2, 5000),
      row(3),
      row(4, { funnelStage: 'choose', suggestedText: 'Acme vs us for runners' }),
      gsc(5, 1726),
      gsc(6, 942),
      row(7, { funnelStage: 'compare', suggestedText: 'is acme worth it?' }),
      row(8, { funnelStage: 'choose', suggestedText: 'acmeshoes review' }),
    ];
    expect(lock(list, ['Acme']).lockedPreview).toEqual({
      count: 5,
      maxPrompts: 50,
      bofu: 2,
      googleDemand: 1726 + 942,
      namesRival: 2,
    });
  });

  it('reads the same rows readable on every read, whatever order they come in', () => {
    const list = Array.from({ length: 6 }, (_, i) => row(i + 1));
    const once = lock(list)
      .suggestions.filter((s) => !s.locked)
      .map((s) => s.id);
    const again = lock([...list].reverse())
      .suggestions.filter((s) => !s.locked)
      .map((s) => s.id);
    expect(again).toEqual(once);
    // A newer list comes first.
    const newer = row(9, { generatedAt: '2026-12-24T08:00:00.000Z' });
    expect(lock([...list, newer]).suggestions[0].id).toBe('s09');
  });

  it('locks nothing on a list no longer than the readable rows', () => {
    const list = Array.from({ length: 3 }, (_, i) => row(i + 1));
    expect(lock(list)).toEqual({ suggestions: list, lockedPreview: null });
  });
});

describe('namesCompetitor', () => {
  it('matches the whole name in any case and script', () => {
    expect(namesCompetitor('Is Nike better?', 'nike')).toBe(true);
    expect(namesCompetitor('Nikes are great', 'Nike')).toBe(false);
    expect(namesCompetitor('Şok mu BİM mi?', 'BİM')).toBe(true);
    expect(namesCompetitor('New Balance (US)', 'New Balance')).toBe(true);
    expect(namesCompetitor('anything', ' ')).toBe(false);
    expect(namesCompetitor('a+b price', 'a+b')).toBe(true);
  });
});
