import { describe, expect, it } from 'vitest';
import { auditNextGoal } from './next-goal';

const categories = [
  { key: 'structure', weight: 0.5 },
  { key: 'eeat', weight: 0.5 },
];

describe('Audit’s next goal', () => {
  it('names the category where fixing up to three issues lifts the score most', () => {
    const signals = [
      { category: 'eeat', status: 'fail', score: 0 },
      { category: 'eeat', status: 'fail', score: 0 },
      { category: 'eeat', status: 'warn', score: 0.5 },
      { category: 'eeat', status: 'fail', score: 0.9 }, // a fourth, the smallest, left for later
      { category: 'structure', status: 'warn', score: 0.5 },
      { category: 'structure', status: 'pass', score: 1 },
    ];
    // eeat: (0 + 0 + 0.5 + 0.9) / 4 = 0.35; structure: 0.75; total 0.55.
    const goal = auditNextGoal(
      signals,
      { eeat: { score: 0.35, evaluated: 4 }, structure: { score: 0.75, evaluated: 2 } },
      categories,
      0.55,
    );
    // Fixing eeat's three biggest lifts it by 2.5 / 4, the total by half of that.
    expect(goal).toEqual({ category: 'eeat', count: 3, reach: 86 });
  });

  it('never counts an informational signal, and has no goal without an issue', () => {
    expect(
      auditNextGoal(
        [{ category: 'eeat', status: 'fail', score: 0, evidenceLevel: 'informational' }],
        { eeat: { score: 1, evaluated: 1 } },
        categories,
        1,
      ),
    ).toBeNull();
  });

  it('has no goal before a score', () => {
    expect(auditNextGoal([], {}, categories, null)).toBeNull();
  });
});
