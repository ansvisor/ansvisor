import { readFileSync } from 'fs';
import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * "Add" on Where AI bots get stuck (#3834): one page, bot type and kind of
 * error as one Fix action, written from the database's row, never the
 * client's; and its check, read from the stored bot requests.
 */

let db;
let rpc;
let inserted;
let updated;

/** Whether a status matches a PostgREST filter as from-bot-errors.js writes them. */
function matches(filter, status) {
  const one = (f) => {
    const [, op, value] = f.match(/^status\.(in|eq|gte|lt)\.(.+)$/);
    if (op === 'in') return value.slice(1, -1).split(',').map(Number).includes(status);
    if (op === 'eq') return status === Number(value);
    return op === 'gte' ? status >= Number(value) : status < Number(value);
  };
  const ands = [...filter.matchAll(/and\(([^)]*)\)/g)].map((m) => m[1]);
  const rest = filter.replace(/,?and\([^)]*\),?/g, '');
  return ands.some((a) => a.split(',').every(one)) || (rest !== '' && one(rest));
}

function table(name) {
  let rows = [...(db[name] ?? [])];
  const keep = (fn) => ((rows = rows.filter(fn)), chain);
  let op = null;
  let payload;
  const run = () => {
    if (op === 'insert') {
      if (db.conflict && name === 'actions') return { data: null, error: { code: '23505' } };
      inserted.push({ table: name, row: payload });
      return { data: { id: 'a1', action_no: 42, brand_no: 7 }, error: null };
    }
    if (op === 'update') {
      if (rows.length) updated.push({ table: name, row: payload });
      return { data: rows, error: null };
    }
    return { data: rows, error: null };
  };
  const chain = {
    select: () => chain,
    eq: (c, v) => keep((r) => r[c] === v),
    in: (c, v) => keep((r) => v.includes(r[c])),
    gt: (c, v) => keep((r) => Date.parse(r[c]) > Date.parse(v)),
    or: (f) => keep((r) => matches(f, r.status)),
    order: (c, { ascending } = {}) => {
      rows.sort((a, b) => String(a[c] ?? '').localeCompare(String(b[c] ?? '')));
      if (ascending === false) rows.reverse();
      return chain;
    },
    limit: () => chain,
    insert: (row) => ((op = 'insert'), (payload = row), chain),
    update: (row) => ((op = 'update'), (payload = row), chain),
    single: async () => run(),
    maybeSingle: async () => ({ data: run().data?.[0] ?? null, error: null }),
    then: (resolve, reject) => Promise.resolve(run()).then(resolve, reject),
  };
  return chain;
}

vi.mock('../../config/supabase.js', () => ({
  default: { from: (name) => table(name), rpc: (...args) => rpc(...args) },
}));
vi.mock('./priority-data.js', () => ({ priorityOnCreate: async () => ({ priority_score: 60 }) }));
vi.mock('./brand-language.js', () => ({ brandLanguage: async () => db.language }));

const {
  botErrorDedupKey,
  botErrorOf,
  botReadAgain,
  closeBotErrorAction,
  sendBotErrorToActionCenter,
} = await import('./from-bot-errors.js');
const { BOT_ERROR_COPY, botErrorTaskText } = await import('./bot-error-copy.js');
const { checkKind } = await import('./task-checks.js');

const LAST = '2026-12-20T10:00:00+00:00';
const ROW = {
  page: '/pricing',
  type: 'user',
  kind: 'blocked',
  status: 403,
  hits: 38,
  last_at: LAST,
  last_ok_at: null,
  bots: ['chatgpt-user', 'claude-user'],
};
const SENT = { page: '/pricing', type: 'user', kind: 'blocked', userId: 'u1' };

beforeEach(() => {
  db = {
    language: 'en',
    brand_domains: [{ brand_id: 'b1', domain: 'https://Acme.example/' }],
  };
  inserted = [];
  updated = [];
  rpc = vi.fn(async () => ({ data: { rows: [ROW] }, error: null }));
});

describe('sendBotErrorToActionCenter', () => {
  it('writes one Fix action and one task from the row as the database has it', async () => {
    expect(await sendBotErrorToActionCenter('b1', SENT)).toMatchObject({
      actionId: 'a1',
      actionNo: 42,
      created: true,
    });
    // Read again for this brand and page only.
    expect(rpc).toHaveBeenCalledWith(
      'ai_bot_errors',
      expect.objectContaining({ p_brand_id: 'b1', p_page: '/pricing' }),
    );
    const [action, task, event] = inserted;
    expect(action).toMatchObject({
      table: 'actions',
      row: {
        brand_id: 'b1',
        kind: 'bot_errors',
        category: 'fix',
        impact: 'high',
        kpi_keys: [],
        dedup_key: botErrorDedupKey(SENT),
        payload: { page: '/pricing', botType: 'user', errorKind: 'blocked', status: 403, hits: 38 },
      },
    });
    expect(task.row).toMatchObject({
      action_id: 'a1',
      title: 'Let ChatGPT-User and Claude-User read /pricing',
      details: {
        check: 'auto',
        type: 'technical',
        url: 'https://acme.example/pricing',
        botError: { page: '/pricing', type: 'user', kind: 'blocked', since: LAST },
      },
    });
    expect(checkKind({ task_key: null, details: task.row.details })).toBe('botRead');
    expect(event).toMatchObject({ table: 'action_events', row: { event: 'created' } });
  });

  it("writes the task in the brand's language", async () => {
    db.language = 'tr';
    await sendBotErrorToActionCenter('b1', SENT);
    expect(inserted[1].row.title).toBe(
      '/pricing sayfasını şu botlara açın: ChatGPT-User ve Claude-User',
    );
  });

  it('returns the open action for the same row, without a second one', async () => {
    db.actions = [
      { id: 'a9', action_no: 9, brand_id: 'b1', status: 'new', dedup_key: botErrorDedupKey(SENT) },
    ];
    expect(await sendBotErrorToActionCenter('b1', SENT)).toMatchObject({
      actionId: 'a9',
      created: false,
    });
    expect(inserted).toEqual([]);
  });

  it('is a 404 once the row left the list, or was never on it', async () => {
    for (const asked of [{ kind: 'server' }, { type: 'training' }, { page: '/other' }]) {
      await expect(sendBotErrorToActionCenter('b1', { ...SENT, ...asked })).rejects.toMatchObject({
        status: 404,
      });
    }
    // Another brand's: the function reads nothing.
    rpc.mockResolvedValue({ data: null, error: null });
    await expect(sendBotErrorToActionCenter('b2', SENT)).rejects.toMatchObject({ status: 404 });
    expect(inserted).toEqual([]);
  });

  it('keys one action per page, bot type and kind of error', () => {
    const keys = [
      SENT,
      { ...SENT, page: '/menu' },
      { ...SENT, type: 'search' },
      { ...SENT, kind: 'server' },
    ].map(botErrorDedupKey);
    expect(new Set(keys).size).toBe(4);
  });
});

describe('botReadAgain', () => {
  const error = { page: '/pricing', type: 'user', kind: 'blocked', since: LAST };
  const event = (status, day, over = {}) => ({
    brand_id: 'b1',
    page: '/pricing',
    bot_type: 'user',
    status,
    occurred_at: `2026-12-${day}T00:00:00Z`,
    ...over,
  });
  const read = (events, over = {}) => {
    db.ai_bot_events = events;
    return botReadAgain('b1', { ...error, ...over });
  };

  it('passes on a read by the same type of bot after the error, a 304 too', async () => {
    expect(await read([event(200, 21)])).toBe(true);
    expect(await read([event(304, 21)])).toBe(true);
    expect(await read([event(200, 19)])).toBe(false);
    expect(await read([event(null, 21)])).toBe(false);
    expect(await read([])).toBe(false);
  });

  it("doesn't count another type, page or brand", async () => {
    expect(await read([event(200, 21, { bot_type: 'training' })])).toBe(false);
    expect(await read([event(200, 21, { page: '/menu' })])).toBe(false);
    expect(await read([event(200, 21, { brand_id: 'b2' })])).toBe(false);
  });

  it('stays open while the same error comes back after the read', async () => {
    expect(await read([event(200, 21), event(429, 22)])).toBe(false);
    expect(await read([event(200, 21), event(403, 22), event(200, 23)])).toBe(true);
    // Another kind of error is another row.
    expect(await read([event(200, 21), event(503, 22)])).toBe(true);
  });

  it('counts a redirect for a missing page only', async () => {
    expect(await read([event(301, 21)], { kind: 'missing' })).toBe(true);
    expect(await read([event(301, 21)])).toBe(false);
    expect(await read([event(302, 21)], { kind: 'server' })).toBe(false);
  });
});

describe('closeBotErrorAction', () => {
  const now = new Date('2026-12-25T03:00:00Z');
  const action = { id: 'a1', kind: 'bot_errors', status: 'new' };

  it('completes the action, with its line in the History', async () => {
    db.actions = [action];
    expect(await closeBotErrorAction('a1', now)).toBe(true);
    expect(updated).toEqual([
      { table: 'actions', row: expect.objectContaining({ status: 'completed' }) },
    ]);
    expect(inserted[0].row).toMatchObject({ event: 'status_changed', data: { to: 'completed' } });
  });

  it('leaves it open while other work is, or once someone moved it', async () => {
    db.actions = [action];
    db.action_tasks = [{ id: 't2', action_id: 'a1', status: 'todo' }];
    expect(await closeBotErrorAction('a1', now)).toBe(false);
    db.action_tasks = [];
    db.actions = [{ ...action, status: 'dismissed' }];
    expect(await closeBotErrorAction('a1', now)).toBe(false);
    expect(updated).toEqual([]);
  });
});

describe('botErrorOf', () => {
  it('reads only a whole error on this module’s own task', () => {
    const botError = { page: '/a', type: 'user', kind: 'missing', since: LAST };
    expect(botErrorOf({ source: 'bot_errors', botError })).toEqual(botError);
    expect(botErrorOf({ source: 'traffic_pages', botError })).toBeNull();
    expect(botErrorOf({ source: 'bot_errors' })).toBeNull();
    expect(botErrorOf({ source: 'bot_errors', botError: { ...botError, type: 'x' } })).toBeNull();
    expect(botErrorOf({ source: 'bot_errors', botError: { ...botError, since: 'x' } })).toBeNull();
  });
});

describe('botErrorTaskText', () => {
  it('fills every value in, in all 13 languages', () => {
    const locales = Object.keys(BOT_ERROR_COPY);
    expect(locales).toHaveLength(13);
    for (const locale of locales) {
      for (const kind of ['blocked', 'missing', 'server']) {
        const text = botErrorTaskText(
          { page: '/a', kind, type: 'search', status: 503, hits: 3, bots: ['GPTBot'] },
          locale,
        );
        expect(JSON.stringify(text), `${locale} ${kind}`).not.toMatch(/\{\w+\}|undefined/);
        expect(text.title, `${locale} ${kind}`).toContain('/a');
      }
    }
  });
});

/** The list (00704) and the check read the same statuses, or a task would close while its row stays. */
describe("00704's groups", () => {
  const sql = readFileSync(
    new URL('../../../../supabase/migrations/00704_ai_bot_errors.sql', import.meta.url),
    'utf8',
  );
  const source = readFileSync(new URL('./from-bot-errors.js', import.meta.url), 'utf8');

  it('are the ones the check reads', () => {
    expect(sql).toContain("when e.status in (401, 403, 429) then 'blocked'");
    expect(sql).toContain("when e.status in (404, 410) then 'missing'");
    expect(sql).toContain("when e.status >= 500 then 'server'");
    expect(source).toContain("blocked: 'status.in.(401,403,429)'");
    expect(source).toContain("missing: 'status.in.(404,410)'");
    expect(source).toContain("server: 'status.gte.500'");
  });

  it('are read for a person who can access the brand, never by a visitor', () => {
    expect(sql).toContain('if not public.can_access_brand(p_brand_id)');
    expect(sql).toMatch(/revoke all on function public\.ai_bot_errors\([^)]*\) from public, anon;/);
  });
});
