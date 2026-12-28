import { describe, expect, it } from 'vitest';
import { keywordRefusal } from './keyword-import-rounds';

describe('keywordRefusal', () => {
  it('names the API’s own refusals, and nothing else', () => {
    expect(keywordRefusal('rounds_per_day')).toBe('rounds_per_day');
    expect(keywordRefusal('imports_per_day')).toBe('imports_per_day');
    expect(keywordRefusal('running')).toBe('groups_changed');
    expect(keywordRefusal('plan_limit')).toBeNull();
    expect(keywordRefusal('toString')).toBeNull();
    expect(keywordRefusal(undefined)).toBeNull();
  });
});
