import { describe, expect, it } from 'vitest';
import {
  FUNNEL_STAGES,
  STAGE_INTENTS,
  SUGGESTION_STAGES,
  parseFunnelStage,
  stageIntents,
  stageOfIntent,
} from './funnel-stages';
import { OPTION_INTENTS } from './playbooks/recommend';

describe('the funnel stages', () => {
  it('put every intent prompt_volumes keeps in exactly one stage', () => {
    const intents = FUNNEL_STAGES.flatMap((stage) => [...STAGE_INTENTS[stage]]);
    expect(new Set(intents).size).toBe(intents.length);
    expect(intents.sort()).toEqual(
      [
        'best-top',
        'comparison',
        'how-to',
        'problem-solving',
        'recommendation',
        'vs-review',
        'what-is',
      ].sort(),
    );
  });

  it('read a prompt’s stage from its intent', () => {
    expect(stageOfIntent('how-to')).toBe('learn');
    expect(stageOfIntent('what-is')).toBe('learn');
    expect(stageOfIntent('problem-solving')).toBe('learn');
    expect(stageOfIntent('comparison')).toBe('compare');
    expect(stageOfIntent('vs-review')).toBe('compare');
    expect(stageOfIntent('best-top')).toBe('choose');
    expect(stageOfIntent('recommendation')).toBe('choose');
  });

  it('give no stage to a prompt with no intent, or one no stage holds', () => {
    expect(stageOfIntent(null)).toBeNull();
    expect(stageOfIntent(undefined)).toBeNull();
    expect(stageOfIntent('')).toBeNull();
    expect(stageOfIntent('navigational')).toBeNull();
  });

  it('read a stage from the address, and nothing else', () => {
    expect(parseFunnelStage('compare')).toBe('compare');
    expect(parseFunnelStage('Compare')).toBeUndefined();
    expect(parseFunnelStage('')).toBeUndefined();
    expect(parseFunnelStage(null)).toBeUndefined();
    expect(parseFunnelStage('toString')).toBeUndefined();
  });

  it("send a stage's intents to the reads, and none without a stage", () => {
    expect(stageIntents('choose')).toEqual(['best-top', 'recommendation']);
    expect(stageIntents(undefined)).toBeUndefined();
    expect(stageIntents(null)).toBeUndefined();
    // A copy: the reads can't change the grouping.
    expect(stageIntents('learn')).not.toBe(STAGE_INTENTS.learn);
  });

  it('are the grouping the playbook recommendation reads', () => {
    expect(OPTION_INTENTS.category).toBe(STAGE_INTENTS.learn);
    expect(OPTION_INTENTS.compare).toBe(STAGE_INTENTS.compare);
    expect(OPTION_INTENTS.shelf).toBe(STAGE_INTENTS.choose);
  });
});

describe('the stages a suggestion may be asked for', () => {
  it('are the three stages and balanced, as the API takes them', () => {
    expect(SUGGESTION_STAGES).toEqual(['learn', 'compare', 'choose', 'balanced']);
  });
});
