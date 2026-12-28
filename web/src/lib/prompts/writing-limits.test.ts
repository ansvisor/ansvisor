import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  MONTHLY_PROMPTS,
  TRIAL_MONTHLY_PROMPTS,
  WRITING_LIMIT,
  WRITING_OFF,
  isWritingRefusal,
  plansFrom,
} from './writing-limits';

describe('the monthly allowance', () => {
  it('is the number the server holds a workspace to', () => {
    const server = readFileSync(
      join(process.cwd(), '..', 'server', 'src', 'lib', 'prompt-writing.js'),
      'utf8',
    );
    const number = (name: string) =>
      Number(new RegExp(`${name}\\s*[:=]\\s*([\\d_]+)`).exec(server)?.[1].replaceAll('_', ''));
    expect(number('starter')).toBe(MONTHLY_PROMPTS.starter);
    expect(number('growth')).toBe(MONTHLY_PROMPTS.growth);
    expect(number('enterprise')).toBe(MONTHLY_PROMPTS.enterprise);
    expect(number('TRIAL_MONTHLY_PROMPTS')).toBe(TRIAL_MONTHLY_PROMPTS);
    expect(server).toContain(`'${WRITING_LIMIT}'`);
    expect(server).toContain(`'${WRITING_OFF}'`);
  });

  it('offers the workspace its own plan and the larger ones', () => {
    expect(plansFrom('starter')).toEqual(['starter', 'growth']);
    expect(plansFrom('growth')).toEqual(['growth']);
    expect(plansFrom('enterprise')).toEqual([]);
  });

  it('knows its own refusals', () => {
    expect(isWritingRefusal('writing_limit')).toBe(true);
    expect(isWritingRefusal('plan')).toBe(false);
  });
});
