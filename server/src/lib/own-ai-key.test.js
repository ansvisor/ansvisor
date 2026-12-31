import { createCipheriv, randomBytes } from 'node:crypto';
import Anthropic from '@anthropic-ai/sdk';
import { APICallError, RetryError } from 'ai';
import { afterEach, expect, it, vi } from 'vitest';

vi.mock('../config/supabase.js', () => ({ default: {} }));
vi.mock('./chat-notices/own-key.js', () => ({ notifyOwnKeyFailure: vi.fn() }));
vi.mock('./logger.js', () => ({ logger: { error: vi.fn() }, default: {} }));
const { canReadOwnKeys, decryptApiKey, keyFailureOf, markOwnKeyFailing, ownKeyInPlan } =
  await import('./own-ai-key.js');

const master = randomBytes(32);
const env = { ANSVISOR_ENCRYPTION_KEY: master.toString('base64') };
/** As web/src/lib/agent/key-encryption.ts saves one. */
const seal = (text) => {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', master, iv);
  const ct = Buffer.concat([cipher.update(text, 'utf8'), cipher.final()]);
  const parts = { iv, tag: cipher.getAuthTag(), ct };
  return JSON.stringify({
    v: 1,
    ...Object.fromEntries(Object.entries(parts).map(([k, b]) => [k, b.toString('base64')])),
  });
};
afterEach(() => vi.unstubAllEnvs());

it('reads a key the web app saved, and none it can’t', () => {
  const sealed = seal('sk-test');
  expect(decryptApiKey(sealed, env)).toBe('sk-test');
  const other = { ANSVISOR_ENCRYPTION_KEY: randomBytes(32).toString('base64') };
  expect(decryptApiKey(sealed, other)).toBeNull();
  expect(decryptApiKey(sealed, {})).toBeNull();
  expect(decryptApiKey('{}', env)).toBeNull();
  expect([canReadOwnKeys(env), canReadOwnKeys({ ANSVISOR_ENCRYPTION_KEY: 'short' })]).toEqual([
    true,
    false,
  ]);
});

it('gives own keys to Enterprise alone, not to an agency contract', () => {
  vi.stubEnv('IS_CLOUD', 'true');
  expect(ownKeyInPlan({ plan: 'enterprise', contract_plan: null })).toBe(true);
  expect(ownKeyInPlan({ plan: 'enterprise', contract_plan: 'agency_10' })).toBe(false);
  expect(ownKeyInPlan({ plan: 'growth' })).toBe(false);
  expect(ownKeyInPlan(null)).toBe(false);
});

const failed = (statusCode, responseBody = '') =>
  new APICallError({ message: 'No', url: 'x', requestBodyValues: {}, statusCode, responseBody });

it.each([
  ['a refused key', 'openai', failed(401), 'invalid'],
  ['no credit', 'openrouter', failed(402), 'no_credit'],
  ['a used-up quota', 'openai', failed(429, '{"code":"insufficient_quota"}'), 'no_credit'],
  ['Google’s refusal', 'google', failed(400, 'API_KEY_INVALID'), 'invalid'],
  ['a model that isn’t there', 'azure', failed(404, 'DeploymentNotFound'), 'model'],
  ['too many calls', 'openai', failed(429), null],
  ['an outage', 'openai', failed(503), null],
  ['OpenRouter’s moderation', 'openrouter', failed(403), null],
  ['no answer', 'openai', new Error('timeout'), null],
])('tells what %s says about the key', (_what, provider, error, expected) => {
  expect(keyFailureOf(provider, error)?.class ?? null).toBe(expected);
});

it('looks into retries, and at Anthropic’s own errors', () => {
  const retried = new RetryError({
    message: 'x',
    reason: 'maxRetriesExceeded',
    errors: [failed(503), failed(401)],
  });
  expect(keyFailureOf('openai', retried)).toEqual({ class: 'invalid', status: 401 });
  const low = Anthropic.APIError.generate(
    400,
    { error: { message: 'Your credit balance is too low' } },
    'No',
    new globalThis.Headers(),
  );
  expect(keyFailureOf('anthropic', low)?.class).toBe('no_credit');
});

it('tells the Admins as Chat does only when Chat runs on the key', async () => {
  const db = (rows) => {
    const query = {};
    for (const op of ['from', 'update', 'eq', 'is']) query[op] = () => query;
    query.select = async () => ({ data: rows });
    return query;
  };
  const notify = vi.fn();
  const mark = (rows) =>
    markOwnKeyFailing('o1', 'openai', { class: 'invalid', status: 401 }, { db: db(rows), notify });
  expect(await mark([{ active: false }])).toBe(false);
  expect(notify).not.toHaveBeenCalled();
  expect(await mark([{ active: true }])).toBe(true);
  expect(notify).toHaveBeenCalledWith(expect.objectContaining({ orgId: 'o1', provider: 'openai' }));
});
