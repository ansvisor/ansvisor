import { expect, it } from 'vitest';
import { compareSignals } from './compare-signals';
import type { AuditSignalStatus } from '@/lib/actions/audits';
const row = (key: string, status: AuditSignalStatus, score: number | null = null) => ({
  key,
  status,
  score,
  label: key,
});
it('matches keys across rubric versions, independent of order, and preserves both scores', () => {
  const prev = [
    row('a', 'fail', 0),
    row('b', 'pass'),
    row('gone', 'warn'),
    row('c', 'na'),
    row('same', 'fail'),
  ];
  const now = [
    row('b', 'warn'),
    row('new', 'pass'),
    row('a', 'warn', 0.5),
    row('same', 'fail'),
    row('c', 'pass'),
  ];
  const diff = compareSignals(prev, now);
  expect(diff.improved).toEqual([{ before: prev[0], after: now[2] }]);
  expect(diff.worse[0].after.key).toBe('b');
  expect(diff.added).toEqual([{ before: undefined, after: now[1] }]);
  expect(diff.unchanged[0].after.key).toBe('same');
  expect(diff.applicability[0].after.key).toBe('c');
});
it('treats equal statuses as unchanged even if the score moved', () => {
  expect(compareSignals([row('a', 'warn', 0.6)], [row('a', 'warn', 0.5)]).unchanged).toHaveLength(
    1,
  );
  expect(compareSignals([], []).added).toEqual([]);
});
