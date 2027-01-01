/**
 * Tables kept in memory for the simulation's tests: as much of PostgREST as
 * its code asks for. A dotted column looks into a joined row.
 */
export function memoryDb(tables, { replaced = [], standing = [], done = {} } = {}) {
  const valueOf = (row, path) => path.split('.').reduce((v, key) => v?.[key], row) ?? null;
  const from = (name) => {
    tables[name] ??= [];
    const filters = [];
    const orders = [];
    let [op, payload, range, key] = ['select', null, null, 'result_id'];
    const run = () => {
      if (op === 'insert') {
        const added = [payload]
          .flat()
          .map((row) => ({ id: `${name}-${tables[name].length}`, ...row }));
        const live = (r) => ['waiting', 'running', undefined].includes(r.status);
        if (['simulation_runs', 'simulation_agent_runs'].includes(name)) {
          if (tables[name].some((r) => r.brand_id === added[0].brand_id && live(r)))
            return { error: { code: '23505', message: 'duplicate' } };
          added[0].status = 'waiting';
        }
        tables[name].push(...added);
        return { data: added };
      }
      if (op === 'upsert') {
        const rows = [payload].flat();
        const keyOf = (r) =>
          key
            .split(',')
            .map((k) => r[k])
            .join(' ');
        const ids = rows.map(keyOf);
        tables[name] = [...tables[name].filter((r) => !ids.includes(keyOf(r))), ...rows];
        return {};
      }
      let rows = tables[name].filter((r) => filters.every((f) => f(r)));
      if (op === 'delete') tables[name] = tables[name].filter((r) => !rows.includes(r));
      if (op === 'update') rows.forEach((r) => Object.assign(r, payload));
      for (const [column, up] of [...orders].reverse())
        rows = [...rows].sort(
          (a, b) => (valueOf(a, column) < valueOf(b, column) ? -1 : 1) * (up ? 1 : -1),
        );
      return { data: range ? rows.slice(range[0], range[1] + 1) : rows };
    };
    const one = async () => {
      const { data, error } = run();
      return { data: data?.[0] ?? null, error };
    };
    const filter = (test) => (column, value) => {
      filters.push((row) => test(valueOf(row, column), value));
      return query;
    };
    const write = (kind) => (rows, options) => {
      [op, payload, key] = [kind, rows, options?.onConflict ?? key];
      return query;
    };
    const query = {
      select: () => query,
      insert: write('insert'),
      update: write('update'),
      upsert: write('upsert'),
      delete: write('delete'),
      eq: filter((a, b) => a === b),
      is: filter((a, b) => a === b),
      in: filter((a, b) => b.includes(a)),
      gt: filter((a, b) => a > b),
      gte: filter((a, b) => a >= b),
      lte: filter((a, b) => a <= b),
      lt: filter((a, b) => a < b),
      order: (column, { ascending = true } = {}) => {
        orders.push([column, ascending]);
        return query;
      },
      range: (a, b) => {
        range = [a, b];
        return query;
      },
      single: one,
      maybeSingle: one,
      then: (done, fail) => Promise.resolve().then(run).then(done, fail),
    };
    return query;
  };
  return {
    from,
    rpc: (fn) =>
      Promise.resolve({
        data:
          { simulation_prompt_standing: standing, simulation_prompts_done: done }[fn] ?? replaced,
      }),
    tables,
  };
}
