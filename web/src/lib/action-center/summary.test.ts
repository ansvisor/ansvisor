import { describe, expect, it } from 'vitest';
import { splitPercents, workSplit } from './summary';

describe('workSplit', () => {
  it('splits the work with a person into helped by an agent and the team’s own', () => {
    expect(workSplit({ byAgents: 4, withYou: 10, withAgentHelp: 3 })).toEqual({
      agents: 4,
      helped: 3,
      team: 7,
    });
  });
});

describe('splitPercents', () => {
  it('rounds to whole percents that add up to 100', () => {
    expect(splitPercents({ agents: 1, helped: 1, team: 1 })).toEqual({
      agents: 33,
      helped: 33,
      team: 34,
    });
    expect(splitPercents({ agents: 0, helped: 0, team: 0 })).toEqual({
      agents: 0,
      helped: 0,
      team: 0,
    });
  });
});
