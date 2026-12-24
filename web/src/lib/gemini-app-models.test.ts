import { describe, expect, it } from 'vitest';
import { isGeminiAppModel } from './gemini-app-models';

describe('isGeminiAppModel', () => {
  it('knows the Gemini app’s model names', () => {
    for (const name of ['3.1 Flash-Lite', '3.5 Flash-Lite', '4 Hydrogen', '2.5 Pro']) {
      expect(isGeminiAppModel(name), name).toBe(true);
    }
  });

  it('leaves every other engine’s models alone', () => {
    for (const name of [
      'gpt-5-5',
      'o3',
      'claude-sonnet-5-5',
      'grok-4',
      'sonar',
      'gemini-web',
      '4',
    ]) {
      expect(isGeminiAppModel(name), name).toBe(false);
    }
  });
});
