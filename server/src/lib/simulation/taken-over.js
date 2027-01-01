/**
 * Whether another server took a run up again (resume.js), having heard nothing
 * from this one: its hold on the allowance is that one's then.
 */
export async function takenOver(db, table, run) {
  const { data } = await db.from(table).select('status, attempt').eq('id', run.id).maybeSingle();
  return ['waiting', 'running'].includes(data?.status) && data.attempt !== run.attempt;
}
