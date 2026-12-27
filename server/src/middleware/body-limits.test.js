import { AsyncLocalStorage } from 'node:async_hooks';
import { readFile } from 'node:fs/promises';
import express from 'express';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

vi.mock('../lib/logger.js', () => {
  const logger = { warn: vi.fn(), error: vi.fn(), info: vi.fn(), debug: vi.fn() };
  return { default: logger, logger };
});

const {
  DEFAULT_BODY_LIMIT,
  LARGE_BODY_ROUTES,
  readFormBody,
  readJsonBody,
  readLargeApiBody,
  readLargeInternalBody,
  refuseLargeBody,
} = await import('./body-limits.js');

const MB = 1024 * 1024;
const bytesOf = (limit) => Number.parseInt(limit, 10) * MB;
/** A JSON body of exactly `bytes`. */
const jsonOf = (bytes) => `{"a":"${'x'.repeat(bytes - 8)}"}`;
const SECRET = 'cron-secret';
const SESSION = 'Bearer session';
const ID = '11111111-1111-4111-8111-111111111111';
const isInternal = (path) => path.startsWith('/api/internal/');

let server;
let baseUrl;

/** Mounted as server.js mounts them; every route answers how much it read. */
beforeAll(async () => {
  vi.stubEnv('CRON_SECRET', SECRET);
  const store = new AsyncLocalStorage();
  const echo = (req, res) =>
    res.json({
      read: req.body?.a?.length ?? null,
      raw: Buffer.isBuffer(req.body) ? req.body.length : null,
      scoped: store.getStore() ?? null,
    });
  const app = express();
  app.use('/cloro/callback', express.raw({ type: 'application/json', limit: '50mb' }));
  app.use(readJsonBody);
  app.use(readFormBody);
  app.use(readLargeInternalBody);
  app.use('/api/internal', (req, res) =>
    req.headers.authorization === `Bearer ${SECRET}`
      ? echo(req, res)
      : res.status(401).json({ success: false, message: 'Unauthorized' }),
  );
  app.use('/cloro/callback', echo);
  app.use('/webhooks', echo);
  app.use(
    '/api',
    (req, res, next) => store.run('scope', next),
    (req, res, next) =>
      req.headers.authorization === SESSION ? next() : res.status(401).json({ message: 'no' }),
    readLargeApiBody,
    echo,
  );
  app.use(refuseLargeBody);
  app.use((err, req, res, _next) => res.status(err.status || 500).json({ code: 'other' }));
  await new Promise((resolve) => {
    server = app.listen(0, resolve);
  });
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

afterAll(async () => {
  vi.unstubAllEnvs();
  await new Promise((resolve) => server.close(resolve));
});

const send = async (path, body, { auth, type = 'application/json' } = {}) => {
  const res = await fetch(`${baseUrl}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': type, ...(auth ? { Authorization: auth } : {}) },
    body,
  });
  return { status: res.status, body: await res.json() };
};

const tooLarge = (size) => ({
  success: false,
  code: 'too_large',
  error: `The request is larger than ${size}.`,
  message: `The request is larger than ${size}.`,
});

describe('the default limit', () => {
  it('is 2 MB', () => expect(DEFAULT_BODY_LIMIT).toBe('2mb'));

  it.each(['/api/prompts/suggest', '/webhooks/content/x/status'])(
    'reads 2 MB of JSON on %s and refuses a byte more with 413 too_large',
    async (path) => {
      const fits = await send(path, jsonOf(2 * MB), { auth: SESSION });
      expect(fits.status).toBe(200);
      expect(fits.body.read).toBe(2 * MB - 8);
      const over = await send(path, jsonOf(2 * MB + 1), { auth: SESSION });
      expect(over).toEqual({ status: 413, body: tooLarge('2 MB') });
    },
  );

  it('holds for a form, on a large route too', async () => {
    const form = { auth: SESSION, type: 'application/x-www-form-urlencoded' };
    for (const path of ['/webhooks/content/x/status', '/api/content-drafts/send']) {
      expect((await send(path, 'a=xyz', form)).body.read).toBe(3);
      const over = await send(path, `a=${'x'.repeat(2 * MB)}`, form);
      expect(over).toEqual({ status: 413, body: tooLarge('2 MB') });
    }
  });

  it('leaves a body read raw before it alone', async () => {
    const res = await send('/cloro/callback', jsonOf(3 * MB));
    expect(res).toMatchObject({ status: 200, body: { raw: 3 * MB } });
  });
});

describe('the large routes', () => {
  it.each(LARGE_BODY_ROUTES.map((r) => [r.path, r.limit]))(
    '%s reads up to %s, and refuses a byte more',
    async (route, limit) => {
      const path = route.replace(/:\w+/g, ID);
      const auth = isInternal(route) ? `Bearer ${SECRET}` : SESSION;
      const bytes = bytesOf(limit);
      expect(bytes).toBeGreaterThan(bytesOf(DEFAULT_BODY_LIMIT));

      const fits = await send(path, jsonOf(bytes), { auth });
      expect(fits.status).toBe(200);
      expect(fits.body.read).toBe(bytes - 8);

      const over = await send(path, jsonOf(bytes + 1), { auth });
      expect(over).toEqual({ status: 413, body: tooLarge(`${Number.parseInt(limit, 10)} MB`) });
    },
    60_000,
  );

  it.each(LARGE_BODY_ROUTES.map((r) => [r.path]))(
    '%s answers a stranger 401, its body unread',
    async (route) => {
      const path = route.replace(/:\w+/g, ID);
      // A body the parser would refuse as broken JSON, had it read it.
      const res = await send(path, 'not json', { auth: 'Bearer wrong' });
      expect(res.status).toBe(401);
    },
  );

  it('match as Express matches: any case, a last slash', async () => {
    const res = await send('/API/Content-Drafts/Send/', jsonOf(3 * MB), { auth: SESSION });
    expect(res.status).toBe(200);
  });

  it('are the named paths only', async () => {
    for (const path of ['/api/content-drafts/send/more', `/api/content-drafts/${ID}/brief`]) {
      expect((await send(path, jsonOf(3 * MB), { auth: SESSION })).status).toBe(413);
    }
  });

  it('keep the request’s own store past the read', async () => {
    const res = await send('/api/reports/summary', jsonOf(3 * MB), { auth: SESSION });
    expect(res.body.scoped).toBe('scope');
  });
});

describe('refuseLargeBody', () => {
  it('leaves any other error to the global handler', async () => {
    const res = await send('/api/prompts/suggest', '{broken', { auth: SESSION });
    expect(res).toEqual({ status: 400, body: { code: 'other' } });
  });
});

/** What a route's own schema allows, in the widest characters: its limit must hold it. */
describe('the limits hold what the routes accept', () => {
  const wide = (chars) => 'あ'.repeat(chars);
  const limitOf = (path) => bytesOf(LARGE_BODY_ROUTES.find((r) => r.path === path).limit);
  const bytes = (value) => Buffer.byteLength(JSON.stringify(value));
  const page = { draftId: ID, title: wide(300), slug: wide(200), html: wide(1_000_000) };
  const locked = Array.from({ length: 500 }, () => wide(5000));

  it.each([
    ['/api/content-drafts/publish-cms', () => ({ brandId: ID, page })],
    ['/api/internal/chat/go-live/send', () => ({ orgId: ID, page })],
    ['/api/content-drafts/:draftId/audit-estimate', () => ({ brandId: ID, html: page.html })],
    ['/api/content-drafts/:draftId/suggestions', () => ({ locked })],
    ['/api/content-drafts/:draftId/handoff', () => ({ locked })],
    ['/api/content-drafts/:draftId/write', () => ({ locked })],
    ['/api/content-drafts/:draftId/rewrite', () => ({ locked })],
    [
      '/api/keyword-imports/:id/chunks/:seq',
      () => ({
        keywords: Array.from({ length: 5000 }, () => ({ text: wide(200), volume: 1e12 })),
      }),
    ],
    [
      '/api/internal/prompt-data-sets',
      () => ({ keywords: Array.from({ length: 5000 }, () => wide(200)) }),
    ],
    [
      '/api/content-faqs/pages/list',
      () => ({ urls: Array.from({ length: 200 }, () => wide(10_000)) }),
    ],
    [
      '/api/internal/chat/schedules/email',
      () => ({ attachment: { filename: 'a.pdf', content: 'A'.repeat(7_200_000) } }),
    ],
  ])('%s', (path, body) => {
    expect(bytes(body())).toBeLessThan(limitOf(path));
  });

  it('/api/content-drafts/send: 25 of the longest pages in plain letters', () => {
    const pages = Array.from({ length: 25 }, () => ({ ...page, html: 'x'.repeat(1_000_000) }));
    expect(bytes({ brandId: ID, pages })).toBeLessThan(limitOf('/api/content-drafts/send'));
  });
});

/** server.js can't be imported here (it listens and starts the crons), so it is read. */
describe("server.js's mount", () => {
  it('reads the raw routes first, then the small bodies, and the large ones after the caller', async () => {
    const source = await readFile(new URL('../server.js', import.meta.url), 'utf8');
    const order = [
      "app.use('/cloro/callback', express.raw({ type: 'application/json', limit: '50mb' }));",
      "app.use('/anakin/callback', express.raw({ type: 'application/json', limit: '50mb' }));",
      "app.use('/webhooks/slack', express.raw({ type: () => true, limit: '256kb' }));",
      "app.use('/shopify/webhooks', express.raw({ type: () => true, limit: '1mb' }));",
      "app.use('/', botIngestRoutes);",
      "app.use('/', trafficRoutes);",
      'app.use(readJsonBody);',
      'app.use(readFormBody);',
      "app.use('/api', apiLimiter);",
      'app.use(readLargeInternalBody);',
      "app.use('/api/internal/chat/schedules', internalChatSchedulesRoutes);",
      '  Middleware.decodeToken.bind(Middleware),',
      '  readLargeApiBody,\n  refuseDemoBrandWrites,\n  requireActiveSubscription,',
      'app.use(refuseLargeBody);',
      'app.use((err, req, res, next) => {',
    ].map((line) => source.indexOf(line));
    expect(order).not.toContain(-1);
    expect(order).toEqual([...order].sort((a, b) => a - b));
    // No other parser reads every route.
    expect(source).not.toMatch(/app\.use\((bodyParser|express)\.(json|urlencoded)\(/);
  });

  it('names only routes that exist', async () => {
    const files = {
      'content-drafts': 'content-drafts.js',
      integrations: 'integrations.js',
      reports: 'reports.js',
      'keyword-imports': 'keyword-imports.js',
      'content-faqs': 'content-faqs.js',
      'internal/prompt-data-sets': 'internal-prompt-data-sets.js',
      'internal/chat/go-live': 'internal-chat-go-live.js',
      'internal/chat/schedules': 'internal-chat-schedules.js',
    };
    for (const { path } of LARGE_BODY_ROUTES) {
      const mount = Object.keys(files).find((m) => path.startsWith(`/api/${m}`));
      const source = await readFile(new URL(`../routes/${files[mount]}`, import.meta.url), 'utf8');
      const rest = path.slice(`/api/${mount}`.length) || '/';
      expect(source.replace(/\(\s+/g, '('), path).toMatch(
        new RegExp(`router\\.(post|put)\\('${rest}'`),
      );
    }
  });
});
