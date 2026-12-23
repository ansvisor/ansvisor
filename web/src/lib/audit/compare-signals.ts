import type { AuditSignal } from '@/lib/actions/audits';

type Value = Pick<AuditSignal, 'key' | 'status' | 'score'>;
type Current = Value & Pick<AuditSignal, 'label'>;
type Change = { before: Value | undefined; after: Current };
const rank = { fail: 0, warn: 1, pass: 2 };

// Compare the current rubric by stable key. Retired checks have no current
// verdict, and becoming applicable is neither a win nor a regression.
export function compareSignals(previous: Value[], current: Current[]) {
  const prior = new Map(previous.map((signal) => [signal.key, signal]));
  const groups: Record<'improved' | 'worse' | 'added' | 'applicability' | 'unchanged', Change[]> = {
    improved: [],
    worse: [],
    added: [],
    applicability: [],
    unchanged: [],
  };
  for (const after of current) {
    const before = prior.get(after.key);
    const change = { before, after };
    if (!before) groups.added.push(change);
    else if (before.status === after.status) groups.unchanged.push(change);
    else if (before.status === 'na' || after.status === 'na') groups.applicability.push(change);
    else if (rank[after.status] > rank[before.status]) groups.improved.push(change);
    else groups.worse.push(change);
  }
  return groups;
}
