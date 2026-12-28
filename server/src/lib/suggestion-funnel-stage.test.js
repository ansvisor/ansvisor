import { describe, expect, it } from 'vitest';
import {
  FUNNEL_STAGES,
  balancedSplit,
  funnelStageOf,
  stagePartLine,
  stageRule,
  suggestionStageSchema,
  topicPromptStages,
  topicStageRule,
} from './suggestion-funnel-stage.js';

describe('suggestionStageSchema', () => {
  it('takes the three stages and balanced, and nothing else', () => {
    for (const stage of ['learn', 'compare', 'choose', 'balanced']) {
      expect(suggestionStageSchema.safeParse(stage).success).toBe(true);
    }
    for (const stage of ['tofu', 'Learn', '', null, 1]) {
      expect(suggestionStageSchema.safeParse(stage).success).toBe(false);
    }
  });
});

describe('funnelStageOf', () => {
  it('keeps a stage and drops anything else, balanced too', () => {
    expect(FUNNEL_STAGES.map(funnelStageOf)).toEqual(['learn', 'compare', 'choose']);
    expect(funnelStageOf('balanced')).toBeNull();
    expect(funnelStageOf(undefined)).toBeNull();
  });
});

describe('balancedSplit', () => {
  it('gives each stage a third, the rest to the later stages', () => {
    expect(balancedSplit(10)).toEqual({ learn: 3, compare: 3, choose: 4 });
    expect(balancedSplit(5)).toEqual({ learn: 1, compare: 2, choose: 2 });
    expect(balancedSplit(25)).toEqual({ learn: 8, compare: 8, choose: 9 });
    expect(balancedSplit(9)).toEqual({ learn: 3, compare: 3, choose: 3 });
  });
});

describe('stageRule', () => {
  it('is empty without a stage', () => {
    expect(stageRule(undefined)).toBe('');
  });

  it('asks every prompt for the stage picked, the data rules keeping their subject', () => {
    const rule = stageRule('learn');
    expect(rule).toMatch(/^- FUNNEL STAGE: every prompt must be a LEARN \(top of the funnel\)/);
    expect(rule).toContain('how-to, what-is and problem-solving');
    expect(rule).toContain("keep that rule's subject and source");
    expect(stageRule('choose')).toContain('best-of and recommendation questions');
  });

  it('asks a third of each stage for balanced, each with its stage set', () => {
    const rule = stageRule('balanced');
    expect(rule).toContain('about a third of the prompts for each stage');
    expect(rule).toContain("set each one's stage");
    for (const stage of FUNNEL_STAGES) expect(rule).toContain(`  - ${stage} = `);
  });
});

describe('stagePartLine', () => {
  it('gives each part its own angle within the stage', () => {
    const lines = [0, 1, 2, 3].map((part) => stagePartLine('compare', part, 4));
    expect(lines[0]).toMatch(/^- This is part 1 of 4 of one list, written side by side\./);
    expect(new Set(lines).size).toBe(4);
    expect(lines[0]).toContain('"X vs Y"');
  });

  it('gives a balanced part one angle in each stage', () => {
    const line = stagePartLine('balanced', 1, 2);
    expect(line).toMatch(/^- This is part 2 of 2/);
    expect(line).toMatch(/learn: .*; compare: .*; choose: /);
  });
});

describe('topicStageRule and topicPromptStages', () => {
  it('asks a balanced topic’s prompts in stage order, so a prompt’s stage is its place', () => {
    expect(topicStageRule('balanced', 10)).toContain(
      "write each topic's 10 prompts in this order: first 3 for LEARN, then 3 for COMPARE, then 4 for CHOOSE.",
    );
    expect(topicPromptStages('balanced', 5)).toEqual([
      'learn',
      'compare',
      'compare',
      'choose',
      'choose',
    ]);
  });

  it('takes another share, and leaves out a stage it gives none', () => {
    const split = { learn: 0, compare: 1, choose: 1 };
    const rule = topicStageRule('balanced', 2, split);
    expect(rule).toContain('in this order: first 1 for COMPARE, then 1 for CHOOSE.');
    expect(rule).not.toContain('LEARN');
    expect(topicPromptStages('balanced', 2, split)).toEqual(['compare', 'choose']);
  });

  it('asks every prompt for one stage, and gives each that stage', () => {
    expect(topicStageRule('compare', 5)).toMatch(/^- FUNNEL STAGE: every prompt must be a COMPARE/);
    expect(topicPromptStages('choose', 3)).toEqual(['choose', 'choose', 'choose']);
    expect(topicStageRule(undefined, 5)).toBe('');
  });
});
