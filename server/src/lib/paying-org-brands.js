/**
 * The brands of every organization on an active or trialing plan, for the
 * maintenance scripts. A plain read stops at the API's row cap (1,000 on
 * Supabase) without an error, twice here: the organizations, then the
 * brands. A run over a bigger workspace skipped the rest and said nothing.
 * This reads each a page at a time, in id order, until a page comes back
 * short, and asks for the brands a hundred organizations at a time so the
 * `in` filter stays a short URL.
 *
 * Takes the client as an argument so a script passes supabaseAdmin and a
 * test passes a stand-in.
 *
 * @param {object} db - a Supabase client
 * @param {string} brandColumns - the brand columns to select, which must include id
 * @param {{ pageSize?: number, orgChunk?: number }} [options]
 * @returns {Promise<object[]>}
 */
export async function brandsOfPayingOrgs(
  db,
  brandColumns,
  { pageSize = 1000, orgChunk = 100 } = {},
) {
  const pages = async (build) => {
    const rows = [];
    let after = null;
    for (;;) {
      let query = build().order('id', { ascending: true }).limit(pageSize);
      if (after) query = query.gt('id', after);
      const { data, error } = await query;
      if (error) throw new Error(error.message);
      const page = data ?? [];
      rows.push(...page);
      if (page.length < pageSize) return rows;
      after = page[page.length - 1].id;
    }
  };

  const orgs = await pages(() =>
    db.from('organizations').select('id').in('subscription_status', ['active', 'trialing']),
  );
  const orgIds = orgs.map((o) => o.id);
  const brands = [];
  for (let i = 0; i < orgIds.length; i += orgChunk) {
    const chunk = orgIds.slice(i, i + orgChunk);
    brands.push(
      ...(await pages(() => db.from('brands').select(brandColumns).in('organization_id', chunk))),
    );
  }
  return brands;
}
