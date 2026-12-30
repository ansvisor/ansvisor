import { describe, expect, it } from 'vitest';
import {
  formShares,
  isFormUnknown,
  isLowFormSample,
  parseAnswerForms,
  parseAnswerFormsData,
} from './answer-forms';

const raw = { key: 'chatgpt', named: 60, read: 50, known: 40, list: 30, text: 20, table: 4 };
const row = (over: object = {}) =>
  parseAnswerFormsData({ platforms: [{ ...raw, ...over }] })!.platforms[0];

describe('answer forms', () => {
  it('reads the function’s rows and prompts, and null without any', () => {
    expect(parseAnswerFormsData(null)).toBeNull();
    const data = parseAnswerFormsData({
      counted_from: '2026-12-28',
      platforms: [raw],
      brands: [{ ...raw, key: '' }],
      gaps_total: 12,
      gaps: [
        { prompt_id: 'p1', text: 'Best?', names: ['Rival'], result_id: 'r1', platform: 'chatgpt' },
      ],
    })!;
    expect(data.countedFrom).toBe('2026-12-28');
    expect(data.brands[0].key).toBe('');
    expect(data.gapsTotal).toBe(12);
    expect(data.gaps[0]).toEqual({
      promptId: 'p1',
      text: 'Best?',
      names: ['Rival'],
      resultId: 'r1',
      platform: 'chatgpt',
    });
    expect(parseAnswerFormsData({})).toMatchObject({ platforms: [], brands: [], gaps: [] });
  });

  it('takes shares over the known answers, and lets them pass 100%', () => {
    expect(formShares(row())).toEqual({ list: 75, text: 50, table: 10 });
    expect(formShares(row({ known: 0 }))).toBeNull();
    expect(isLowFormSample(row({ known: 19 }))).toBe(true);
    expect(isLowFormSample(row())).toBe(false);
  });

  it('calls a platform unknown when most of its answers had no formatting', () => {
    expect(isFormUnknown(row({ read: 50, known: 10 }))).toBe(true);
    expect(isFormUnknown(row({ read: 50, known: 25 }))).toBe(false);
    expect(isFormUnknown(row({ read: 0, known: 0 }))).toBe(false);
  });

  it('labels the known forms alone, in their order', () => {
    expect(parseAnswerForms(['table', 'list'])).toEqual(['list', 'table']);
    expect(parseAnswerForms(['unknown'])).toEqual([]);
    expect(parseAnswerForms(null)).toEqual([]);
  });
});
