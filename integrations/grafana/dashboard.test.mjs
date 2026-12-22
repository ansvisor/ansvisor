// Checks ansvisor-dashboard.json against docs/api-reference/openapi.yaml:
// every panel and variable calls a real Public Metrics API path with
// parameters that path declares, and the JSON carries no secrets.
// Run: node --test integrations/grafana
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

const here = new URL('.', import.meta.url);
const raw = readFileSync(new URL('ansvisor-dashboard.json', here), 'utf8');
const dashboard = JSON.parse(raw);
const spec = readFileSync(new URL('../../docs/api-reference/openapi.yaml', here), 'utf8');

const BASE = '${base_url}';

/** Path → query parameter names, read from the spec's `paths:` block. */
function specPaths() {
  const lines = spec.split('\n');
  const shared = {};
  let inShared = false;
  let current = null;
  for (const line of lines) {
    if (/^  parameters:$/.test(line)) inShared = true;
    else if (/^  \S/.test(line)) inShared = false;
    if (!inShared) continue;
    const key = line.match(/^    (\w+):$/);
    if (key) current = key[1];
    const name = line.match(/^      name: (\S+)$/);
    if (current && name) shared[current] = name[1];
  }

  const paths = {};
  let path = null;
  for (const line of lines) {
    const p = line.match(/^  (\/api\/v1\/[\w-]+):$/);
    if (p) {
      path = p[1];
      paths[path] = new Set();
      continue;
    }
    if (/^\S/.test(line) || /^  \S/.test(line)) path = null;
    if (!path) continue;
    const ref = line.match(/\$ref: "#\/components\/parameters\/(\w+)"/);
    if (ref) paths[path].add(shared[ref[1]]);
    const name = line.match(/^ {8}- name: (\S+)$/);
    if (name) paths[path].add(name[1]);
  }
  return paths;
}

function queries() {
  const out = [];
  for (const panel of dashboard.panels) {
    for (const t of panel.targets ?? []) out.push({ where: `panel "${panel.title}"`, q: t });
  }
  for (const v of dashboard.templating.list) {
    if (v.query?.infinityQuery)
      out.push({ where: `variable "${v.name}"`, q: v.query.infinityQuery });
  }
  return out;
}

test('the spec lists the Public Metrics API paths', () => {
  assert.ok(Object.keys(specPaths()).length >= 5);
});

test('every query calls a path in the OpenAPI spec with declared parameters', () => {
  const paths = specPaths();
  const all = queries();
  assert.ok(all.length >= 8, 'expected a query per panel');
  for (const { where, q } of all) {
    assert.ok(q.url.startsWith(BASE + '/'), `${where}: URL must start with ${BASE}`);
    const path = q.url.slice(BASE.length);
    assert.ok(paths[path], `${where}: ${path} is not in openapi.yaml`);
    for (const { key } of q.url_options?.params ?? []) {
      assert.ok(paths[path].has(key), `${where}: ${path} has no "${key}" parameter`);
    }
  }
});

test('panels with metrics send the brand and the dashboard time range', () => {
  for (const { where, q } of queries()) {
    if (q.url.endsWith('/api/v1/brands')) continue;
    const params = Object.fromEntries(q.url_options.params.map((p) => [p.key, p.value]));
    assert.equal(params.brand_id, '${brand_id}', where);
    assert.equal(params.date_from, '${__from:date:YYYY-MM-DD}', where);
    assert.equal(params.date_to, '${__to:date:YYYY-MM-DD}', where);
  }
});

test('every query uses the Infinity data source input', () => {
  for (const panel of dashboard.panels) {
    assert.equal(panel.datasource.type, 'yesoreyeram-infinity-datasource');
    assert.equal(panel.datasource.uid, '${DS_INFINITY}');
  }
});

test('the dashboard holds no API key or auth header', () => {
  assert.doesNotMatch(raw, /ans_[A-Za-z0-9]/);
  assert.doesNotMatch(raw, /bearer/i);
  assert.doesNotMatch(raw, /authorization/i);
  for (const { where, q } of queries()) {
    assert.deepEqual(
      q.url_options.headers ?? [],
      [],
      `${where}: headers belong in the data source`,
    );
  }
});
