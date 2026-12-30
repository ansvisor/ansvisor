import fs from 'node:fs';
import { describe, expect, it, vi } from 'vitest';

vi.mock('../config/supabase.js', () => ({ default: {} }));
const { goalView } = await import('./visibility-goal.js');

// The web's cases (web/src/lib/visibility-goal.test.ts): both say the same of a goal.
const cases = JSON.parse(
  fs.readFileSync(
    new URL('../../../web/src/lib/visibility-goal.cases.json', import.meta.url),
    'utf8',
  ),
);

describe('a goal in the Monday summary (#4235)', () => {
  it.each(cases)('$name', ({ goal, same, today, paused, expect: want }) => {
    const { status, start, now } = goalView(goal, same, { today, paused });
    expect({ status, start, now }).toEqual(want);
  });
});
