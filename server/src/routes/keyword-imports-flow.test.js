import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import express from 'express';

/**
 * A person's keywords the whole way (#3645, 00731), on tables kept in
 * memory: sent, grouped and shown with a model called for the topics only; then the groups
 * kept, and only those, written at their stages. What the plan's cap leaves
 * waits for the next round, and an import from before 00731 goes on.
 */

let db;
let nextId;
const generateObject = vi.hoisted(() => vi.fn());
const reserveAiBudget = vi.hoisted(() => vi.fn());

const uuid = () => `00000000-0000-4000-8000-${String(++nextId).padStart(12, '0')}`;
const DEFAULTS = {
  keyword_imports: {
    status: 'uploading',
    stop_reason: null,
    work_started_at: null,
    groups: 0,
    groups_written: 0,
    prompts_written: 0,
    used: 0,
  },
  keyword_import_groups: { status: 'waiting', skipped: false, prompts: 0, rounds: 0 },
};

/** A query over the tables in memory: the filters and orders the routes use. */
function from(name) {
  const rows = (db[name] ??= []);
  const tests = [];
  const orders = [];
  let op = 'select';
  let payload;
  let options = {};
  let slice = [0, Infinity];
  const run = () => {
    if (op === 'insert' || op === 'upsert') {
      const added = [payload].flat().map((r) => ({
        id: uuid(),
        created_at: new Date().toISOString(),
        started_at: new Date().toISOString(),
        expires_at: new Date(Date.now() + 30 * 864e5).toISOString(),
        ...DEFAULTS[name],
        ...r,
      }));
      rows.push(...added);
      return { data: added, error: null };
    }
    let found = rows.filter((r) => tests.every((t) => t(r)));
    if (op === 'update') found.forEach((r) => Object.assign(r, payload));
    if (op === 'delete') db[name] = rows.filter((r) => !found.includes(r));
    const count = found.length;
    for (const [column, up] of [...orders].reverse()) {
      found = [...found].sort(
        (a, b) => (a[column] > b[column] ? 1 : a[column] < b[column] ? -1 : 0) * (up ? 1 : -1),
      );
    }
    found = found.slice(...slice).map((r) => ({ ...r }));
    return { data: options.head ? null : found, count, error: null };
  };
  const q = {
    select: (_columns, o) => ((options = o ?? options), q),
    insert: (r) => ((op = 'insert'), (payload = r), q),
    upsert: (r) => ((op = 'upsert'), (payload = r), q),
    update: (r) => ((op = 'update'), (payload = r), q),
    delete: () => ((op = 'delete'), q),
    eq: (c, v) => (c.includes('.') || tests.push((r) => r[c] === v), q),
    neq: (c, v) => (tests.push((r) => r[c] !== v), q),
    in: (c, v) => (tests.push((r) => v.includes(r[c])), q),
    is: (c, v) => (tests.push((r) => (r[c] ?? null) === v), q),
    lt: (c, v) => (tests.push((r) => r[c] < v), q),
    gt: (c, v) => (tests.push((r) => r[c] > v), q),
    gte: (c, v) => (tests.push((r) => r[c] >= v), q),
    order: (c, o) => (orders.push([c, o?.ascending !== false]), q),
    limit: (n) => ((slice = [0, n]), q),
    range: (a, b) => ((slice = [a, b + 1]), q),
    single: async () => ({ data: run().data[0], error: null }),
    maybeSingle: async () => ({ data: run().data[0] ?? null, error: null }),
    then: (resolve, reject) => Promise.resolve(run()).then(resolve, reject),
  };
  return q;
}

/** The database's category prices (00635), for the ids asked, the brand's own only. */
const rpc = vi.fn(async (_name, args) => ({
  data: (db.category_prices ?? []).filter(
    (r) => r.brand_id === args.p_brand_id && args.p_only_ids.includes(r.category_id),
  ),
  error: null,
}));

vi.mock('../config/supabase.js', () => ({
  default: { from: (name) => from(name), rpc: (...args) => rpc(...args) },
}));
vi.mock('ai', () => ({ generateObject }));
vi.mock('../lib/ai-provider.js', () => ({ resolveModel: (id) => id }));
vi.mock('../lib/plan-guard.js', () => ({
  requireFeature: () => (_req, _res, next) => next(),
  getOrgPlan: async () => db.plan,
  reserveAiBudget,
}));
vi.mock('../lib/access.js', () => ({
  MANAGER_ROLES: ['admin', 'manager'],
  assertBrandAccess: async () => ({ orgId: 'o1' }),
  assertRole: async () => {},
}));
vi.mock('../lib/kept-topic-prompts.js', () => ({
  insertSuggestionRows: async (rows) => {
    db.prompt_suggestions.push(...rows);
    return rows;
  },
}));

const { default: router } = await import('./keyword-imports.js');

/** The call that sorts groups under topics, as they are grouped. */
const isTopicCall = ({ system }) => system.startsWith('You sort groups');
/** The calls that wrote prompts. */
const writes = () => generateObject.mock.calls.filter(([c]) => !isTopicCall(c));

/** Each group of a call: its id, label, the prompts it wants and its keywords. */
const ASKED =
  /^(G\d+): "(.*)"\n(?: {2}topic: .*\n)? {2}write: (\d+) prompts\n(?: {2}(?!keywords).*\n)* {2}keywords: (.*)$/gm;

const BRAND = '33333333-3333-4333-8333-333333333333';
let server;
let baseUrl;

const call = async (method, path, body) => {
  const res = await fetch(`${baseUrl}${path}`, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, body: await res.json() };
};

const settled = (id) =>
  vi.waitFor(() => {
    const row = db.keyword_imports.find((r) => r.id === id);
    expect(row.status).toBe('ready');
    expect(row.work_started_at).toBe(null);
  });

/** A list sent and grouped, as the window does it: the import's id. */
async function group(texts, settings = {}) {
  const created = await call('POST', '/', { brandId: BRAND, ...settings });
  expect(created.status).toBe(201);
  const { id } = created.body;
  const keywords = texts.map((text) => ({ text, volume: null }));
  expect((await call('PUT', `/${id}/chunks/0`, { keywords })).status).toBe(200);
  expect((await call('POST', `/${id}/start`)).status).toBe(202);
  await settled(id);
  return id;
}

const PRICE = [
  'trail shoes price',
  'cheap trail shoes',
  'buy trail shoes',
  'trail shoes under 100',
];
const LEARN = ['how to lace boots', 'why boots squeak', 'how to dry boots'];
const PLAIN = ['wool socks', 'ski socks', 'red socks'];

/** The groups a round offers, by the word they share. */
const offerOf = async (id) => (await call('GET', `/${id}`)).body.round;
/** The brand's keywords, over all its lists. */
const listed = async (query = '') => (await call('GET', `/list?brandId=${BRAND}${query}`)).body;
const named = (round, word) => round.groups.find((g) => g.label.toLowerCase().includes(word));

beforeEach(async () => {
  nextId = 0;
  rpc.mockClear();
  db = {
    plan: { limits: { maxPrompts: 250 } },
    brands: [{ id: BRAND, name: 'Acme', description: null, language: 'en' }],
    topics: [],
    prompts: [],
    prompt_suggestions: [],
    keyword_imports: [],
  };
  reserveAiBudget.mockReset().mockResolvedValue({ charge: vi.fn(), release: vi.fn() });
  // Two prompts for each group asked, or the one it wants, covering every keyword
  // shown; the model calls each "compare".
  // Asked for topics it names none, so the keywords' words decide.
  generateObject.mockReset().mockImplementation(async ({ prompt, system }) => ({
    usage: {},
    object: {
      groups: (isTopicCall({ system }) ? [] : [...prompt.matchAll(ASKED)]).map(
        ([, group, label, want, keywords]) => ({
          group,
          topic: label,
          prompts: [1, 2].slice(0, Number(want)).map((n) => ({
            text: `Question ${n} about ${label}?`,
            stage: 'compare',
            keywords: JSON.parse(`[${keywords}]`),
          })),
        }),
      ),
    },
  }));
  const app = express();
  app.use(express.json({ limit: '5mb' }));
  app.use((req, _res, next) => {
    req.user = { id: 'u1' };
    req.log = { error: vi.fn(), info: vi.fn(), warn: vi.fn() };
    next();
  });
  app.use('/', router);
  await new Promise((resolve) => {
    server = app.listen(0, resolve);
  });
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

afterEach(async () => {
  await new Promise((resolve) => server.close(resolve));
});

describe('looking before writing', () => {
  it('groups and shows with no prompt written and no round used', async () => {
    const id = await group([...PRICE, ...LEARN, ...PLAIN], {
      stages: ['learn', 'compare', 'choose'],
    });
    const round = await offerOf(id);
    expect(named(round, 'trail')).toEqual(
      expect.objectContaining({ size: 4, stage: 'choose', ticked: true }),
    );
    expect(named(round, 'boots').stage).toBe('learn');
    expect(named(round, 'socks').stage).toBe(null);
    expect(named(round, 'socks').sample).toEqual(['red socks', 'ski socks', 'wool socks']);
    expect(writes()).toEqual([]);
    expect(db.prompt_suggestions).toEqual([]);
    expect(db.keyword_import_rounds ?? []).toEqual([]);

    // Coming back later finds it waiting there.
    const { body } = await call('GET', `/?brandId=${BRAND}`);
    expect(body.import).toEqual(
      expect.objectContaining({ id, status: 'ready', groups_waiting: 3, groups_written: 0 }),
    );
  });

  it('writes only the groups kept, at the stages picked, in one call', async () => {
    const id = await group([...PRICE, ...LEARN, ...PLAIN], {
      stages: ['learn', 'compare', 'choose'],
    });
    const round = await offerOf(id);
    const res = await call('POST', `/${id}/next`, {
      groups: [
        { id: named(round, 'boots').id, stage: 'choose' },
        { id: named(round, 'socks').id, stage: null },
      ],
    });
    expect(res.status).toBe(202);
    await settled(id);
    expect(writes()).toHaveLength(1);
    expect(writes()[0][0].prompt).not.toMatch(/trail/i);
    const stages = Object.fromEntries(
      db.prompt_suggestions.map((s) => [s.source_data.groupLabel, s.funnel_stage]),
    );
    // Its own pick; and the model's, from the same call, for the one on Auto.
    expect(stages).toEqual({ Boots: 'choose', Socks: 'compare' });

    // The one unticked waits, and comes back unticked.
    const later = await offerOf(id);
    expect(later.groups.map((g) => [g.label, g.ticked])).toEqual([['Trail shoes', false]]);
  });

  it('gives every group the one stage ticked', async () => {
    const id = await group([...PRICE, ...LEARN], { stages: ['compare'] });
    const round = await offerOf(id);
    expect(round.stages).toEqual(['compare']);
    expect(round.groups.map((g) => g.stage)).toEqual(['compare', 'compare']);
  });

  it('writes for every keyword of a short list, even when none go together', async () => {
    const texts = ['trail shoes price', 'wool socks', 'camping stove', 'head torch', 'rain jacket'];
    const id = await group(texts);
    const round = await offerOf(id);
    expect(round.groups).toHaveLength(5);
    expect(round.groups.every((g) => g.ticked && !g.other)).toBe(true);
    expect((await call('GET', `/${id}`)).body.import.groups_waiting).toBe(5);
    await call('POST', `/${id}/next`);
    await settled(id);
    const asked = generateObject.mock.calls.map(([c]) => c.prompt).join();
    for (const t of texts) expect(asked).toContain(`"${t}"`);
    expect(db.prompt_suggestions).toHaveLength(10);
  });

  it("writes a short list's stray keyword beside its real groups", async () => {
    const id = await group([...PRICE, 'wool socks']);
    expect((await offerOf(id)).groups.map((g) => [g.label, g.ticked])).toEqual([
      ['Trail shoes', true],
      ['Wool socks', true],
    ]);
  });
});

describe('topics', () => {
  const SHOES = '44444444-4444-4444-8444-444444444444';
  const id0 = '55555555-5555-4555-8555-555555555555';

  it("shows each group's topic, and writes under the one picked", async () => {
    db.topics = [
      { id: SHOES, name: 'Trail shoes', brand_id: BRAND, is_active: true },
      { id: id0, name: 'Winter', brand_id: BRAND, is_active: true },
    ];
    const id = await group([...PRICE, ...LEARN, ...PLAIN]);
    const round = await offerOf(id);
    expect(named(round, 'trail').topicId).toBe(SHOES);
    expect(named(round, 'boots')).toEqual(
      expect.objectContaining({ topicId: null, topicName: 'Boots' }),
    );
    expect(round.newTopics.sort()).toEqual(['Boots', 'Socks']);
    await call('POST', `/${id}/next`, {
      groups: [
        { id: named(round, 'trail').id, stage: null },
        { id: named(round, 'boots').id, stage: null, newTopic: 'Socks' },
        { id: named(round, 'socks').id, stage: null, topicId: id0 },
      ],
    });
    await settled(id);
    expect(
      Object.fromEntries(
        db.prompt_suggestions.map((s) => [s.source_data.groupLabel, [s.topic_id, s.topic_name]]),
      ),
    ).toEqual({
      'Trail shoes': [SHOES, 'Trail shoes'],
      Boots: [null, 'Socks'],
      Socks: [id0, 'Winter'],
    });
    // No topic is made by the import itself.
    expect(db.topics).toHaveLength(2);
  });

  it("takes no topic that isn't the brand's, nor a new one of another name", async () => {
    db.topics = [{ id: SHOES, name: 'Shoes', brand_id: 'another brand', is_active: true }];
    const id = await group(LEARN);
    const [boots] = (await offerOf(id)).groups;
    for (const pick of [{ topicId: SHOES }, { newTopic: 'Anything' }]) {
      const res = await call('POST', `/${id}/next`, {
        groups: [{ id: boots.id, stage: null, ...pick }],
      });
      expect([res.status, res.body.code]).toEqual([409, 'groups_changed']);
    }
    expect(writes()).toEqual([]);
  });

  /** 120 subjects of three keywords with no word in common. */
  const word = (i) => `zq${'bcdfghjklm'[Math.floor(i / 10) % 10]}${'aeiou'[i % 5]}${i}x`;
  const big = Array.from({ length: 120 }, (_, i) =>
    ['alpha', 'beta', 'gamma'].map((c) => `${c}${i}q ${word(i)}`),
  ).flat();

  it.each([[3], [5]])(
    'makes ten new topics at most with 250 prompts at %i a group, over two rounds',
    async (per) => {
      // The model names a topic for each group while it may, then takes the first there is.
      db.plan = { limits: { maxPrompts: 3000 } };
      const write = generateObject.getMockImplementation();
      generateObject.mockImplementation(async (c) => {
        if (!isTopicCall(c)) return write(c);
        const asked = [...c.prompt.matchAll(/^(G\d+): "(.*?)"/gm)];
        const full = c.system.includes('No new topic');
        return {
          usage: {},
          object: { groups: asked.map(([, g, name]) => ({ group: g, topic: full ? 'T1' : name })) },
        };
      });
      const id = await group(big, { promptsPerGroup: per });
      const first = await offerOf(id);
      expect(first.groups).toHaveLength(120);
      expect(first.newTopics).toHaveLength(10);
      await call('POST', `/${id}/next`);
      await settled(id);
      // One of its topics became the brand's meanwhile: it is that one now, and still counts.
      db.topics = [{ id: SHOES, name: first.newTopics[0], brand_id: BRAND, is_active: true }];
      const second = await offerOf(id);
      expect(second.newTopics).toHaveLength(10);
      const strayed = second.groups.find((g) => g.ownTopic !== g.topicName);
      const refused = await call('POST', `/${id}/next`, {
        groups: [{ id: strayed.id, stage: null, newTopic: strayed.ownTopic }],
      });
      expect(refused.body.code).toBe('groups_changed');
      await call('POST', `/${id}/next`);
      await settled(id);
      const names = new Set(db.prompt_suggestions.map((s) => s.topic_name));
      expect(names.size).toBeLessThanOrEqual(10);
    },
  );
});

describe('used keywords (00758)', () => {
  /** The model writes one prompt a group, covering its first keyword alone. */
  const coverFirst = () =>
    generateObject.mockImplementation(async ({ prompt, system }) => ({
      usage: {},
      object: {
        groups: (isTopicCall({ system }) ? [] : [...prompt.matchAll(ASKED)]).map(
          ([, group, , , keywords]) => {
            const [first] = JSON.parse(`[${keywords}]`);
            return {
              group,
              prompts: [{ text: `What about ${first}?`, stage: 'learn', keywords: [first] }],
            };
          },
        ),
      },
    }));
  const state = async (id) => (await call('GET', `/${id}`)).body.import;

  it('keeps a written group waiting with the keywords nothing was written for', async () => {
    coverFirst();
    const id = await group([...PRICE, ...LEARN]);
    const round = await offerOf(id);
    await call('POST', `/${id}/next`, {
      groups: [
        { id: named(round, 'boots').id, stage: null, prompts: 1 },
        { id: named(round, 'trail').id, stage: null, prompts: 0 },
      ],
    });
    await settled(id);
    const next = await offerOf(id);
    // The one nobody wrote for first, still ticked; then the rest of the other.
    expect(next.groups.map((g) => [g.label, g.size, g.ticked])).toEqual([
      ['Trail shoes', 4, true],
      ['Boots', 2, true],
    ]);
    const [used] = db.keyword_uses.map((r) => r.keyword);
    expect(db.keyword_uses).toHaveLength(1);
    expect(next.groups[1].sample).toHaveLength(2);
    expect(used).toContain('boot');
    expect(await state(id)).toMatchObject({ used: 1, groups_written: 1, groups_waiting: 2 });

    await call('POST', `/${id}/next`, {
      groups: [{ id: next.groups[1].id, stage: null, prompts: 1 }],
    });
    await settled(id);
    // Another keyword of it, and the group is counted once.
    expect(db.keyword_uses).toHaveLength(2);
    expect(await state(id)).toMatchObject({ used: 2, groups_written: 1, prompts_written: 2 });
  });

  it('leaves used keywords out when the same list is sent again', async () => {
    coverFirst();
    const first = await group(LEARN);
    await call('POST', `/${first}/next`);
    await settled(first);
    // Its suggestion may be dismissed or gone by then.
    db.prompt_suggestions = [];
    const again = await group(LEARN);
    expect((await offerOf(again)).groups[0].size).toBe(2);
    expect(await state(again)).toMatchObject({ keywords: 3, used: 1 });
  });

  it('also reads the keywords stored with suggestions from before', async () => {
    db.prompt_suggestions = [
      {
        id: 's1',
        brand_id: BRAND,
        source: 'keyword_import',
        source_data: { keywords: [LEARN[0]] },
      },
    ];
    expect((await offerOf(await group(LEARN))).groups[0].size).toBe(2);
  });

  it('writes a number of prompts for each keyword, like ones counted once', async () => {
    const id = await group(['red socks', 'red sock', 'ski socks', 'wool socks']);
    const [socks] = (await offerOf(id)).groups;
    expect(socks).toMatchObject({ size: 4, distinct: 3 });
    const res = await call('POST', `/${id}/next`, {
      perKeyword: 2,
      length: 'short',
      groups: [{ id: socks.id, stage: null, prompts: 6 }],
    });
    expect(res.status).toBe(202);
    await settled(id);
    const [{ prompt, system }] = writes()[0];
    expect(prompt).toContain('write: 6 prompts');
    expect(prompt.match(/red sock/g)).toHaveLength(1);
    expect(system).toContain('write exactly 2 prompts for each keyword');
    expect(system).toContain('SHORT AND BROAD');
  });
});

describe('keywords picked from the list', () => {
  const state = async (id) => (await call('GET', `/${id}`)).body.import;
  /** As many prompts as wanted, each its own, naming no keyword. */
  const writeAll = () => {
    let n = 0;
    generateObject.mockImplementation(async ({ prompt, system }) => ({
      usage: {},
      object: {
        groups: (isTopicCall({ system }) ? [] : [...prompt.matchAll(ASKED)]).map(
          ([, group, , want]) => ({
            group,
            prompts: Array.from({ length: Number(want) }, () => ({
              text: `Question number ${++n}?`,
              stage: 'compare',
              keywords: [],
            })),
          }),
        ),
      },
    }));
  };

  it('lists them with their prompts, used and unused, and finds one by its letters', async () => {
    const id = await group([...PRICE, ...LEARN]);
    const round = await offerOf(id);
    await call('POST', `/${id}/next`, {
      groups: [{ id: named(round, 'boots').id, stage: null, prompts: 2 }],
    });
    await settled(id);
    expect(await listed()).toMatchObject({ total: 7, prompts: 100 });
    const used = await listed('&state=used');
    expect(used.keywords.map((k) => [k.text, k.prompts])).toEqual(
      expect.arrayContaining(LEARN.map((text) => [text, 2])),
    );
    expect((await listed('&state=unused')).total).toBe(4);
    const found = await listed('&q=SQUEAK');
    expect(found.keywords.map((k) => k.text)).toEqual(['why boots squeak']);
    expect((await call('GET', `/list?brandId=${BRAND}&state=other`)).status).toBe(400);
  });

  it('writes a used one again, from different angles, told what is asked already', async () => {
    writeAll();
    const id = await group([...PRICE, ...LEARN]);
    const pick = (text, prompts) =>
      call('POST', `/${id}/next`, { keywords: [{ text, prompts }], length: 'short' });
    expect((await pick(LEARN[0], 5)).status).toBe(202);
    await settled(id);
    expect(writes()[0][0].prompt).not.toContain('angle:');
    expect(await state(id)).toMatchObject({ used: 1, groups_written: 1, prompts_written: 5 });
    // The other two of its group still wait for a round.
    expect(named(await offerOf(id), 'boots')).toMatchObject({ size: 2, ticked: true });

    generateObject.mockClear();
    expect((await pick(LEARN[0], 50)).status).toBe(202);
    await settled(id);
    const asked = writes().map(([c]) => c.prompt);
    const angles = asked.flatMap((p) => [...p.matchAll(/angle: (.*)/g)].map((m) => m[1]));
    expect(new Set(angles).size).toBe(7);
    expect(asked[0]).toContain('already asked: "Question number 1?"');
    expect(asked[0]).not.toContain(LEARN[1]);
    expect(writes()[0][0].system).toContain('SHORT AND BROAD');
    expect(db.prompt_suggestions).toHaveLength(55);
    expect(new Set(db.prompt_suggestions.map((s) => s.funnel_stage)).size).toBe(3);
    expect(db.prompt_suggestions.every((s) => s.source_data.keywords[0] === LEARN[0])).toBe(true);
    // Used once, however often it is written for.
    expect(await state(id)).toMatchObject({ used: 1, groups_written: 1, prompts_written: 55 });
  });

  it('takes one the list left out: covered by a tracked prompt, or used before', async () => {
    writeAll();
    db.prompts = [{ text: 'How to dry boots?', is_active: true }];
    db.keyword_uses = [{ brand_id: BRAND, keyword: 'socks wool' }];
    const id = await group([...LEARN, 'wool socks']);
    const { body } = await call('GET', `/${id}`);
    expect(body.groups.map((g) => g.key)).not.toContain('left_out');
    expect(body.import.groups_waiting).toBe(body.round.groups.length);
    expect(body.round.newTopics).not.toContain('left_out');
    const used = (await listed('&state=used')).keywords;
    expect(used).toContainEqual(
      expect.objectContaining({ text: 'how to dry boots', covered: true }),
    );
    const res = await call('POST', `/${id}/next`, {
      keywords: [{ text: 'how to dry boots', prompts: 5 }],
    });
    expect(res.status).toBe(202);
    await settled(id);
    expect(db.prompt_suggestions).toHaveLength(5);
    expect(db.prompt_suggestions[0].topic_name).toBeTruthy();
    expect(db.prompt_suggestions[0].source_data.groupLabel).toBe('how to dry boots');
    expect(await state(id)).toMatchObject({ groups_written: 0, prompts_written: 5 });
  });

  it("refuses a keyword that isn't the list's, more than the cap, and one named twice", async () => {
    db.plan = { limits: { maxPrompts: 50 } };
    const id = await group(LEARN);
    const pick = (...keywords) => call('POST', `/${id}/next`, { keywords });
    const stray = await pick({ text: 'someone else', prompts: 5 });
    expect([stray.status, stray.body.code]).toEqual([409, 'groups_changed']);
    expect((await pick({ text: LEARN[0], prompts: 100 })).status).toBe(409);
    expect((await pick({ text: LEARN[0], prompts: 101 })).status).toBe(400);
    const twice = { text: LEARN[0], prompts: 5 };
    expect((await pick(twice, twice)).status).toBe(400);
    expect(db.keyword_import_rounds ?? []).toEqual([]);
  });
});

describe('the brand’s keywords, over all its lists', () => {
  const texts = (body) => body.keywords.map((k) => k.text).sort();
  const later = () => new Promise((resolve) => setTimeout(resolve, 2));
  const pick = (id, ...keywords) =>
    call('POST', `/${id}/next`, { keywords: keywords.map((text) => ({ text, prompts: 1 })) });

  it('adds a new list to the older one, a keyword sent twice once', async () => {
    const first = await group([...PRICE, ...LEARN]);
    await call('POST', `/${first}/next`, {
      groups: [{ id: named(await offerOf(first), 'boots').id, stage: null }],
    });
    await settled(first);
    await later();
    const second = await group(['Red socks', PRICE[0].toUpperCase()]);
    const list = await listed();
    expect(list).toMatchObject({ importId: second, running: false, all: 8, used: 3, total: 8 });
    expect(texts(list)).toContain('Red socks');
    // As the newest list has it.
    expect(texts(list)).toContain(PRICE[0].toUpperCase());
    expect(texts(list)).not.toContain(PRICE[0]);
    // The counts are the whole list's, whatever the search finds.
    expect(await listed('&q=socks&state=unused')).toMatchObject({ all: 8, used: 3, total: 1 });
  });

  it('shows a hundred a page', async () => {
    db.plan = { limits: { maxPrompts: null } };
    await group(Array.from({ length: 130 }, (_, i) => `word${i} thing${i}`));
    expect((await listed()).keywords).toHaveLength(100);
    expect(await listed('&page=1')).toMatchObject({ total: 130 });
    expect((await listed('&page=1')).keywords).toHaveLength(30);
  });

  it('writes for a keyword of an older list, and settles it there', async () => {
    const first = await group(LEARN);
    await later();
    const second = await group(PLAIN);
    expect((await pick(second, LEARN[0], PLAIN[0])).status).toBe(202);
    await settled(second);
    const row = (id) => db.keyword_imports.find((r) => r.id === id);
    expect(row(first)).toMatchObject({ used: 1, groups_written: 1, prompts_written: 0 });
    expect(row(second)).toMatchObject({ used: 1, groups_written: 1, prompts_written: 2 });
    expect(await listed()).toMatchObject({ all: 6, used: 2 });
    expect(await listed('&state=used')).toMatchObject({ total: 2 });
  });

  it('keeps every list 30 days from the last one written from', async () => {
    const first = await group(LEARN);
    await later();
    const second = await group(PLAIN);
    const soon = new Date(Date.now() + 864e5).toISOString();
    for (const row of db.keyword_imports) row.expires_at = soon;
    await pick(second, PLAIN[0]);
    await settled(second);
    const days = (id) =>
      (new Date(db.keyword_imports.find((r) => r.id === id).expires_at) - Date.now()) / 864e5;
    expect(Math.round(days(first))).toBe(30);
    expect(Math.round(days(second))).toBe(30);
  });

  it('takes keywords out of every list that has them', async () => {
    db.prompts = [{ text: 'How to dry boots?', is_active: true }];
    const first = await group([...PRICE, ...LEARN]);
    await later();
    const second = await group([LEARN[0], 'red socks']);
    const res = await call('POST', '/remove', {
      brandId: BRAND,
      keywords: [LEARN[0].toUpperCase(), 'how to dry boots', PRICE[0], 'never sent'],
    });
    expect(res).toEqual({ status: 200, body: { removed: 3 } });
    expect(texts(await listed())).toEqual([...PRICE.slice(1), LEARN[1], 'red socks'].sort());
    const row = (id) => db.keyword_imports.find((r) => r.id === id);
    expect(row(first)).toMatchObject({ keywords: 4, covered: 0 });
    expect(row(second)).toMatchObject({ keywords: 1 });
    expect(named(await offerOf(first), 'trail').size).toBe(3);

    // The last one of a list ends it, and the brand's list goes on.
    await call('POST', '/remove', { brandId: BRAND, keywords: ['red socks'] });
    expect(await listed()).toMatchObject({ importId: first, all: 4 });
    expect((await call('GET', `/?brandId=${BRAND}`)).body.import.id).toBe(first);
  });

  it('neither takes one out nor writes while a round of another list runs', async () => {
    const first = await group(LEARN);
    await later();
    const second = await group(PLAIN);
    Object.assign(
      db.keyword_imports.find((r) => r.id === first),
      { status: 'writing', work_started_at: new Date().toISOString() },
    );
    expect(await listed()).toMatchObject({ importId: second, running: true, all: 6 });
    const out = await call('POST', '/remove', { brandId: BRAND, keywords: [PLAIN[0]] });
    expect([out.status, out.body.code]).toEqual([409, 'running']);
    const write = await pick(second, PLAIN[0]);
    expect([write.status, write.body.code]).toEqual([409, 'running']);
    expect((await listed()).all).toBe(6);
  });

  it('has nothing before the first list', async () => {
    expect(await listed()).toMatchObject({ importId: null, all: 0, total: 0, keywords: [] });
  });

  it('drops the oldest never written past 50,000 keywords together', async () => {
    const [first, second] = [await group(PRICE), (await later(), await group(LEARN))];
    db.keyword_imports.find((r) => r.id === second).keywords = 50_000;
    await later();
    const third = await group(PLAIN);
    expect([...new Set(db.keyword_import_groups.map((g) => g.import_id))]).toEqual([third]);
    expect(db.keyword_imports.find((r) => r.id === first).status).toBe('failed');
    expect(await listed()).toMatchObject({ importId: third, all: 3 });
  });
});

describe('limits', () => {
  /** Twelve groups of three keywords. */
  const many = Array.from({ length: 12 }, (_, i) =>
    ['x', 'y', 'z'].map((c) => `${c}${i} subject${String.fromCharCode(97 + i)}`),
  ).flat();

  it("offers the plan's cap at most, and the rest in the next round", async () => {
    db.plan = { limits: { maxPrompts: 50 } };
    const id = await group(many);
    const first = await offerOf(id);
    expect(first).toMatchObject({ max: 50, prompts: 50 });
    expect(first.groups).toHaveLength(12);
    expect((await call('GET', `/${id}`)).body.import.groups_waiting).toBe(12);
    await call('POST', `/${id}/next`);
    await settled(id);
    const next = await offerOf(id);
    expect(next.groups).toHaveLength(2);
    expect(db.prompt_suggestions).toHaveLength(20);
  });

  it("takes no more prompts than the plan's cap, and no group of another list", async () => {
    db.plan = { limits: { maxPrompts: 50 } };
    const id = await group(many);
    const { groups } = await offerOf(id);
    const ask = (picks) => call('POST', `/${id}/next`, { groups: picks });
    const past = await ask(groups.map((g) => ({ id: g.id, stage: null, prompts: 5 })));
    expect([past.status, past.body.code]).toEqual([409, 'groups_changed']);
    const stray = await ask([{ id: uuid(), stage: null, prompts: 1 }]);
    expect(stray.status).toBe(409);
    const none = await ask([{ id: groups[0].id, stage: null, prompts: 0 }]);
    expect([none.status, none.body.code]).toEqual([409, 'no_groups']);
    expect(writes()).toEqual([]);
    expect(db.keyword_import_rounds ?? []).toEqual([]);
  });

  it('counts a round a write, ten a day, however many lists are grouped', async () => {
    // Eight of the day's before these.
    db.keyword_import_rounds = Array.from({ length: 8 }, () => ({
      id: uuid(),
      brand_id: BRAND,
      started_at: new Date().toISOString(),
    }));
    for (let i = 0; i < 2; i++) {
      const id = await group(PRICE);
      expect((await call('POST', `/${id}/next`)).status).toBe(202);
      await settled(id);
      db.prompt_suggestions = [];
      db.keyword_uses = [];
    }
    const id = await group(PRICE);
    const calls = generateObject.mock.calls.length;
    const res = await call('POST', `/${id}/next`);
    expect([res.status, res.body.code]).toEqual([429, 'rounds_per_day']);
    expect(generateObject.mock.calls.length).toBe(calls);
    // Refused, it waits as it was.
    expect((await offerOf(id)).groups).toHaveLength(1);
  });

  it('keeps every list, and groups ten a day', async () => {
    const written = await group(PRICE);
    await call('POST', `/${written}/next`);
    await settled(written);
    const ids = [];
    for (let i = 0; i < 9; i++) {
      // Each a moment after the one before it.
      await new Promise((resolve) => setTimeout(resolve, 2));
      ids.push(await group(LEARN));
    }
    const kept = new Set(db.keyword_import_groups.map((g) => g.import_id));
    expect([...kept]).toEqual([written, ...ids]);
    const refused = await call('POST', '/', { brandId: BRAND });
    expect([refused.status, refused.body.code]).toEqual([429, 'imports_per_day']);
  });

  it('stops at the AI budget, and the groups not written wait at their stages', async () => {
    const id = await group(LEARN, { stages: ['learn', 'compare', 'choose'] });
    reserveAiBudget.mockRejectedValue(Object.assign(new Error('spent'), { status: 429 }));
    const [boots] = (await offerOf(id)).groups;
    await call('POST', `/${id}/next`, { groups: [{ id: boots.id, stage: 'compare' }] });
    await settled(id);
    expect((await call('GET', `/${id}`)).body.import.stop_reason).toBe('ai_limit');
    expect((await offerOf(id)).groups[0]).toEqual(
      expect.objectContaining({ id: boots.id, stage: 'compare', ticked: true }),
    );
  });

  it('runs one round for two clicks at once', async () => {
    const id = await group(PRICE);
    const answers = await Promise.all([call('POST', `/${id}/next`), call('POST', `/${id}/next`)]);
    expect(answers.map((a) => a.status).sort()).toEqual([202, 409]);
    await settled(id);
    expect(writes()).toHaveLength(1);
    expect(db.keyword_import_rounds).toHaveLength(1);
  });
});

describe('an import from before the step', () => {
  /** As 00666 kept it: one stage for all, one group written, two waiting. */
  function older(stage) {
    const id = uuid();
    db.keyword_imports.push({
      ...DEFAULTS.keyword_imports,
      id,
      organization_id: 'o1',
      brand_id: BRAND,
      status: 'ready',
      stage,
      stages: null,
      language: null,
      prompts_per_group: 5,
      groups: 3,
      groups_written: 1,
      created_at: new Date().toISOString(),
      expires_at: new Date(Date.now() + 864e5).toISOString(),
    });
    db.keyword_import_groups = [
      ['Tents', 'written', ['tents']],
      ['Boots', 'waiting', LEARN],
      ['Socks', 'waiting', PLAIN],
    ].map(([label, status, texts], rank) => ({
      id: uuid(),
      import_id: id,
      key: `term:${label}`,
      label,
      rank,
      status,
      size: texts.length,
      other: false,
      stage: null,
      skipped: false,
      keywords: texts.map((text) => ({ text, volume: null })),
    }));
    return id;
  }

  it('opens with its groups, and writes the next ones through the same step', async () => {
    const id = older('balanced');
    const { body } = await call('GET', `/${id}`);
    expect(body.groups).toHaveLength(3);
    expect(body.import.groups_waiting).toBe(2);
    expect(body.round.groups.map((g) => [g.label, g.stage])).toEqual([
      ['Boots', 'learn'],
      ['Socks', null],
    ]);
    const res = await call('POST', `/${id}/next`, {
      groups: body.round.groups.map((g) => ({ id: g.id, stage: g.stage })),
    });
    expect(res.status).toBe(202);
    await settled(id);
    expect(db.keyword_import_groups.map((g) => g.status)).toEqual(Array(3).fill('written'));
    expect(db.keyword_imports[0].groups_written).toBe(3);
  });

  it('keeps the one stage it was made for', async () => {
    const round = await offerOf(older('choose'));
    expect(round.stages).toEqual(['choose']);
    expect(round.groups.map((g) => g.stage)).toEqual(['choose', 'choose']);
  });
});

describe('a store’s catalog (00734)', () => {
  const OTHER = '44444444-4444-4444-8444-444444444444';
  const id = (n) => `00000000-0000-4000-9000-${String(n).padStart(12, '0')}`;
  const SHOES = id(1);
  const SOCKS = id(2);
  const RUNNER = id(11);
  const RUNS = ['summit runner 3', 'summit runner 3 review', 'buy summit runner 3'];
  const lastCall = () => generateObject.mock.calls.at(-1)[0];

  beforeEach(() => {
    db.catalog_categories = [
      { id: SHOES, brand_id: BRAND, name: 'Shoes > Trail shoes' },
      { id: SOCKS, brand_id: BRAND, name: 'Socks' },
      { id: id(3), brand_id: OTHER, name: 'Boots' },
    ];
    db.catalog_products = [
      { id: RUNNER, brand_id: BRAND, title: 'Summit Runner 3', removed_at: null },
      { id: id(12), brand_id: BRAND, title: 'Wool Hiker', removed_at: null },
      { id: id(13), brand_id: BRAND, title: 'Old Hiker', removed_at: '2026-01-01' },
      { id: id(14), brand_id: OTHER, title: 'Another Boot 9', removed_at: null },
    ];
    db.catalog_variants = [
      { product_id: RUNNER, brand_id: BRAND, price: 160, sale_price: 130, currency: 'USD' },
      { product_id: RUNNER, brand_id: BRAND, price: 160, sale_price: null, currency: 'USD' },
    ];
    db.catalog_product_categories = [{ product_id: RUNNER, category_id: SHOES, brand_id: BRAND }];
    const price = (category_id, category, over) => ({
      brand_id: BRAND,
      category_id,
      category,
      products: 40,
      sales: 0,
      cards: 0,
      price_low: 60,
      price_high: 300,
      price_p25: 80,
      price_p50: 110,
      price_p75: 180,
      price_p90: 240,
      currency: 'USD',
      total: 2,
      ...over,
    });
    db.category_prices = [
      price(SHOES, 'Shoes > Trail shoes'),
      // Its products carry no price.
      price(SOCKS, 'Socks', {
        price_low: null,
        price_high: null,
        price_p25: null,
        price_p50: null,
        price_p75: null,
        price_p90: null,
        currency: null,
      }),
    ];
  });

  it('shows what each group is about, with no prompt written', async () => {
    const imp = await group([...PRICE, ...LEARN, ...PLAIN, ...RUNS]);
    const round = await offerOf(imp);
    expect(round.catalog).toBe(true);
    expect(named(round, 'trail').catalog).toEqual({
      kind: 'category',
      id: SHOES,
      name: 'Shoes > Trail shoes',
    });
    expect(named(round, 'summit').catalog).toEqual({
      kind: 'product',
      id: RUNNER,
      name: 'Summit Runner 3',
    });
    // Another brand sells boots.
    expect(named(round, 'boots').catalog).toBeNull();
    expect(writes()).toEqual([]);
  });

  it('writes with the real prices, in one call, and remembers the category or product', async () => {
    const imp = await group([...PRICE, ...LEARN, ...PLAIN, ...RUNS]);
    expect((await call('POST', `/${imp}/next`)).status).toBe(202);
    await settled(imp);
    expect(writes()).toHaveLength(1);
    const { prompt, system } = lastCall();
    expect(prompt).toContain(
      'the store sells: category "Shoes > Trail shoes", 60–300 USD; budgets: 100, 150, 250 USD',
    );
    expect(prompt).toContain(
      'the store sells: product "Summit Runner 3", 130–160 USD; budgets: 150 USD',
    );
    // No price in the catalog: no band, only the category.
    expect(prompt).toMatch(/the store sells: category "Socks"\n/);
    expect(system).toContain('WHAT THE STORE SELLS');
    const saved = (word) =>
      db.prompt_suggestions.find((r) => r.suggested_text.toLowerCase().includes(word)).source_data
        .catalog;
    expect(saved('trail')).toEqual({ category: 'Shoes > Trail shoes', categoryId: SHOES });
    expect(saved('summit')).toEqual({
      category: 'Shoes > Trail shoes',
      categoryId: SHOES,
      product: 'Summit Runner 3',
      productId: RUNNER,
    });
    expect(saved('boots')).toBeUndefined();
  });

  it('takes the person’s pick, keeps a match they left and drops one they cleared', async () => {
    const imp = await group([...PRICE, ...LEARN, ...PLAIN]);
    const round = await offerOf(imp);
    const pick = (word, more) => ({ id: named(round, word).id, stage: null, ...more });
    const next = await call('POST', `/${imp}/next`, {
      groups: [
        pick('trail'),
        pick('boots', { catalog: { kind: 'product', id: RUNNER } }),
        pick('socks', { catalog: null }),
      ],
    });
    expect(next.status).toBe(202);
    await settled(imp);
    const row = (word) => db.keyword_import_groups.find((g) => g.id === named(round, word).id);
    expect(row('trail').catalog_category_id).toBe(SHOES);
    expect(row('boots').catalog_product_id).toBe(RUNNER);
    expect(row('socks')).toMatchObject({ catalog_category_id: null, catalog_product_id: null });
    expect(lastCall().prompt).not.toContain('"Socks", ');
    expect(lastCall().prompt).not.toContain('category "Socks"');
  });

  it.each([
    ['another brand’s category', { kind: 'category', id: id(3) }],
    ['another brand’s product', { kind: 'product', id: id(14) }],
    ['a product no longer sold', { kind: 'product', id: id(13) }],
    ['a category’s id as a product’s', { kind: 'product', id: SHOES }],
  ])('refuses %s, with no round used', async (_, catalog) => {
    const imp = await group([...PRICE, ...LEARN, ...PLAIN]);
    const round = await offerOf(imp);
    const next = await call('POST', `/${imp}/next`, {
      groups: [{ id: named(round, 'boots').id, stage: null, catalog }],
    });
    expect(next).toMatchObject({ status: 409, body: { code: 'groups_changed' } });
    expect(db.keyword_import_rounds ?? []).toHaveLength(0);
    expect(writes()).toEqual([]);
  });

  it('changes nothing for a brand without a catalog', async () => {
    db.catalog_products = db.catalog_products.filter((p) => p.brand_id !== BRAND);
    const imp = await group([...PRICE, ...LEARN, ...PLAIN]);
    const round = await offerOf(imp);
    expect(round.catalog).toBe(false);
    expect(round.groups.map((g) => g.catalog)).toEqual([null, null, null]);
    expect((await call('POST', `/${imp}/next`)).status).toBe(202);
    await settled(imp);
    expect(rpc).not.toHaveBeenCalled();
    expect(lastCall().prompt).not.toContain('store sells');
    expect(lastCall().system).not.toContain('WHAT THE STORE SELLS');
    expect(db.prompt_suggestions).toHaveLength(6);
    expect(db.prompt_suggestions.some((r) => 'catalog' in r.source_data)).toBe(false);
  });

  it('still writes, without prices, when they can’t be read', async () => {
    const imp = await group([...PRICE, ...LEARN, ...PLAIN]);
    rpc.mockResolvedValueOnce({ data: null, error: { message: 'timeout' } });
    expect((await call('POST', `/${imp}/next`)).status).toBe(202);
    await settled(imp);
    expect(lastCall().prompt).toMatch(/category "Shoes > Trail shoes"\n/);
    expect(db.prompt_suggestions).toHaveLength(6);
  });
});
