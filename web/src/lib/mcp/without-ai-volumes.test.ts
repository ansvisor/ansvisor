import { describe, expect, it } from 'vitest';
import { withoutAiVolumes } from './without-ai-volumes';

describe('withoutAiVolumes', () => {
  it("drops a signal's prompt targets' estimated searches and keeps the rest", () => {
    const signal = {
      id: 's1',
      current_value: 12,
      payload: {
        entity: 'prompts',
        targets: [
          { id: 'p1', label: 'Best coffee subscription?', volume: 5500 },
          { id: 'p2', label: 'Coffee delivery', volume: 0 },
        ],
      },
    };
    expect(withoutAiVolumes(signal)).toEqual({
      id: 's1',
      current_value: 12,
      payload: {
        entity: 'prompts',
        targets: [
          { id: 'p1', label: 'Best coffee subscription?' },
          { id: 'p2', label: 'Coffee delivery' },
        ],
      },
    });
  });

  it("drops a topic opportunity's summed demand and its suggestions' guesses", () => {
    const payload = {
      topicName: 'Cold brew',
      demand: 92_000,
      suggestions: [{ id: 'x1', text: 'Best cold brew maker?', volume: 4000 }],
      trackedPrompts: 3,
    };
    expect(withoutAiVolumes(payload)).toEqual({
      topicName: 'Cold brew',
      suggestions: [{ id: 'x1', text: 'Best cold brew maker?' }],
      trackedPrompts: 3,
    });
  });

  it("drops a play's share of the searches, not its prompt counts", () => {
    const payload = {
      play: {
        id: 'comparison',
        reasons: [{ kind: 'intent', prompts: 6, of: 14, share: 0.52 }],
        supporting: [{ id: 'guide', prompts: 3, of: 14, share: 0.2 }],
      },
      // A share outside a play is another measure, and stays.
      share: 0.4,
    };
    expect(withoutAiVolumes(payload)).toEqual({
      play: {
        id: 'comparison',
        reasons: [{ kind: 'intent', prompts: 6, of: 14 }],
        supporting: [{ id: 'guide', prompts: 3, of: 14 }],
      },
      share: 0.4,
    });
  });

  it("drops a content opportunity's estimates and keeps a Demand level", () => {
    expect(
      withoutAiVolumes({
        promptText: 'Best espresso grinder?',
        estAiVolume: 12_000,
        questionVolume: 3_000,
        visibilityScore: 40,
        demand: 'high',
      }),
    ).toEqual({ promptText: 'Best espresso grinder?', visibilityScore: 40, demand: 'high' });
  });

  it('leaves null and plain values alone', () => {
    expect(withoutAiVolumes(null)).toBeNull();
    expect(withoutAiVolumes('text')).toBe('text');
  });
});
