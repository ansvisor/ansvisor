const MAX_CELL = 60;

/** A plain-text table: a header row, a rule, then one row per item. */
export function table(columns, rows) {
  if (rows.length === 0) return '(none)\n';
  const cells = rows.map((row) => columns.map((col) => cell(col.value(row))));
  const widths = columns.map((col, i) =>
    Math.max(col.label.length, ...cells.map((r) => r[i].length)),
  );
  const line = (values) =>
    values
      .map((value, i) =>
        columns[i].align === 'right' ? value.padStart(widths[i]) : value.padEnd(widths[i]),
      )
      .join('  ')
      .trimEnd();
  const out = [
    line(columns.map((c) => c.label)),
    line(widths.map((w) => '-'.repeat(w))),
    ...cells.map(line),
  ];
  return `${out.join('\n')}\n`;
}

function cell(value) {
  if (value === null || value === undefined || value === '') return '-';
  const text = String(value).replace(/\s+/g, ' ').trim();
  return text.length > MAX_CELL ? `${text.slice(0, MAX_CELL - 1)}…` : text;
}

/** A number rounded to `digits`, or `null` for a missing one. */
export function num(value, digits = 1) {
  if (value === null || value === undefined || Number.isNaN(Number(value))) return null;
  return Number(value).toFixed(digits);
}

export function formatBrands(body) {
  return table(
    [
      { label: 'ID', value: (b) => b.id },
      { label: 'NAME', value: (b) => b.name },
      { label: 'REGION', value: (b) => b.region },
      { label: 'INDUSTRY', value: (b) => b.industry },
    ],
    body.brands ?? [],
  );
}

export function formatVisibility(body) {
  const t = body.totals ?? {};
  const pairs = [
    ['Brand', body.brand?.name],
    ['AI Visibility Score', num(t.aiVisibilityScore)],
    ['Answers', t.resultCount],
    ['Answers mentioning the brand', t.mentionAnswers],
    ['Answers citing the brand', t.citationAnswers],
    [
      'Visible prompts',
      t.promptCount != null ? `${t.visiblePrompts ?? 0} of ${t.promptCount}` : null,
    ],
    ['Mentions', t.totalMentions],
    ['Citations', t.totalCitations],
  ];
  const width = Math.max(...pairs.map(([label]) => label.length));
  let out = pairs.map(([label, value]) => `${label.padEnd(width)}  ${value ?? '-'}`).join('\n');
  out += '\n';
  if (body.topCompetitors?.length) {
    out += '\nTop competitors\n';
    out += table(
      [
        { label: 'NAME', value: (c) => c.name },
        { label: 'MENTIONS', value: (c) => c.mentions, align: 'right' },
        { label: 'SCORE', value: (c) => num(c.score), align: 'right' },
      ],
      body.topCompetitors,
    );
  }
  if (body.note) out += `\nNote: ${body.note}\n`;
  return out;
}

export function formatCompetitors(body) {
  const rows = [
    { ...body.brand, name: `${body.brand?.name ?? ''} (you)`, type: null },
    ...(body.competitors ?? []),
  ];
  let out = table(
    [
      { label: 'NAME', value: (r) => r.name },
      { label: 'TYPE', value: (r) => r.type },
      { label: 'SCORE', value: (r) => num(r.ai_visibility_score), align: 'right' },
      { label: 'MENTIONS', value: (r) => r.total_mentions, align: 'right' },
      { label: 'CITATIONS', value: (r) => r.total_citations, align: 'right' },
      {
        label: 'VISIBLE PROMPTS',
        value: (r) =>
          r.prompt_count != null ? `${r.visible_prompts ?? 0}/${r.prompt_count}` : null,
        align: 'right',
      },
    ],
    rows,
  );
  const sov = body.share_of_voice;
  if (sov) out += `\nShare of voice: ${num(sov.overall_sov_pct)}%\n`;
  return out;
}

export function formatCitations(body) {
  const t = body.totals ?? {};
  let out = `Citations ${t.citations ?? 0} · domains ${t.domains ?? 0} · URLs ${t.urls ?? 0} · answers citing ${t.results_with_citations ?? 0}\n\n`;
  out += table(
    [
      { label: 'DOMAIN', value: (d) => d.domain },
      { label: 'CATEGORY', value: (d) => d.category },
      { label: 'CITATIONS', value: (d) => d.total_citations, align: 'right' },
      { label: 'ANSWERS', value: (d) => d.results_citing, align: 'right' },
      { label: 'USAGE %', value: (d) => num(d.usage_pct), align: 'right' },
    ],
    body.top_domains ?? [],
  );
  return out;
}

export function formatAnswers(body) {
  return table(
    [
      { label: 'DATE', value: (a) => a.created_at?.slice(0, 16).replace('T', ' ') },
      { label: 'PLATFORM', value: (a) => a.platform },
      { label: 'PROMPT', value: (a) => a.prompt?.text },
      { label: 'MENTIONS', value: (a) => a.brand?.mention_count, align: 'right' },
      { label: 'POSITION', value: (a) => a.brand?.position, align: 'right' },
      { label: 'CITATIONS', value: (a) => a.citations?.length, align: 'right' },
      { label: 'SENTIMENT', value: (a) => a.sentiment },
    ],
    body.answers ?? [],
  );
}

export function formatWhoami(body) {
  const pairs = [
    ['Email', body.email],
    ['Organization', body.organizationName],
    ['Role', body.role],
  ];
  return `${pairs.map(([label, value]) => `${label.padEnd(12)}  ${value ?? '-'}`).join('\n')}\n`;
}
