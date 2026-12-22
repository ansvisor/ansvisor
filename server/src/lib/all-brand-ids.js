/**
 * Every brand id, for the maintenance scripts' `--all`. A plain
 * `.select('id')` stops at the API's row cap (1,000 on Supabase) without an
 * error, so a run over more brands than that skipped the rest and said
 * nothing. This reads them a page at a time, in id order, until a page
 * comes back short.
 *
 * Takes the client as an argument so a script passes supabaseAdmin and a
 * test passes a stand-in.
 *
 * @param {object} db - a Supabase client
 * @param {{ activeOnly?: boolean, pageSize?: number }} [options]
 * @returns {Promise<string[]>}
 */
export async function allBrandIds(db, { activeOnly = false, pageSize = 1000 } = {}) {
  const ids = [];
  let after = null;
  for (;;) {
    let query = db.from('brands').select('id').order('id', { ascending: true }).limit(pageSize);
    if (activeOnly) query = query.eq('is_active', true);
    if (after) query = query.gt('id', after);
    const { data, error } = await query;
    if (error) throw new Error(error.message);
    const rows = data ?? [];
    for (const row of rows) ids.push(row.id);
    if (rows.length < pageSize) return ids;
    after = rows[rows.length - 1].id;
  }
}
