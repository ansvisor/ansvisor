import express from 'express';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BRAND, OTHER_BRAND, brewline, faqDb } from '../lib/faqs/__fixtures__/faq-db.js';

/** Content › FAQs' API (#3867): who may read and change, and whose rows. */

let box;
const wake = vi.fn();
const assertWriter = vi.fn();
const assertBrandAccess = vi.fn();
vi.mock('../config/supabase.js', () => ({
  default: { from: (...a) => box.db.from(...a), rpc: (...a) => box.db.rpc(...a) },
}));
vi.mock('../lib/faqs/worker.js', () => ({ wakeFaqWorker: () => wake() }));
vi.mock('./catalog.js', () => ({ assertWriter: (...a) => assertWriter(...a) }));
vi.mock('../lib/access.js', () => ({ assertBrandAccess: (...a) => assertBrandAccess(...a) }));
vi.mock('../middleware/rate-limiter.js', () => ({
  contentFaqRunLimiter: (_q, _s, next) => next(),
  contentFaqEditLimiter: (_q, _s, next) => next(),
}));

const { default: router } = await import('./content-faqs.js');
const { forgetInventories } = await import('../lib/faqs/page-list.js');

const refused = (status) => Object.assign(new Error('no'), { status });
let server;
let call;
beforeEach(async () => {
  forgetInventories();
  wake.mockReset();
  assertWriter.mockReset().mockResolvedValue({ orgId: 'o' });
  assertBrandAccess.mockReset().mockResolvedValue({ orgId: 'o' });
  box = faqDb(brewline());
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    req.user = { id: 'u' };
    req.log = { error: vi.fn() };
    next();
  });
  app.use('/', router);
  server = app.listen(0);
  await new Promise((resolve) => server.once('listening', resolve));
  call = async (method, path, body) => {
    const res = await fetch(`http://127.0.0.1:${server.address().port}${path}`, {
      method,
      headers: { 'content-type': 'application/json' },
      body: body && JSON.stringify(body),
    });
    return { status: res.status, body: await res.json() };
  };
});
afterEach(() => server.close());

const ONE = 'https://brewline.example/products/one';

describe('content faqs routes', () => {
  it('lists the pages for a member', async () => {
    const res = await call('GET', `/pages?brandId=${BRAND}`);
    expect(res.status).toBe(200);
    expect(res.body.rows).toHaveLength(3);
    assertBrandAccess.mockRejectedValue(refused(403));
    expect((await call('GET', `/pages?brandId=${BRAND}`)).status).toBe(403);
  });

  it('starts a run and wakes the worker, for a writer only', async () => {
    const body = { brandId: BRAND, pages: [{ url: ONE }] };
    const res = await call('POST', '/sets', body);
    expect(res).toEqual({ status: 200, body: { started: 1, reopened: 0, busy: 0 } });
    expect(wake).toHaveBeenCalledTimes(1);
    expect((await call('GET', `/status?brandId=${BRAND}`)).body.counts).toEqual({ queued: 1 });

    assertWriter.mockRejectedValue(refused(403));
    expect((await call('POST', '/sets', body)).status).toBe(403);
    expect(wake).toHaveBeenCalledTimes(1);
  });

  it('discards a page’s questions, of a brand the person may change', async () => {
    const id = '00000000-0000-4000-8000-0000000000e1';
    box.rows('faq_sets').push({ id, brand_id: BRAND, page_id: 'pg', status: 'review' });
    const path = `/sets/${id}/discard`;
    assertWriter.mockRejectedValueOnce(refused(403));
    expect((await call('POST', path, { brandId: BRAND })).status).toBe(403);
    expect((await call('POST', path, { brandId: OTHER_BRAND })).status).toBe(409);
    expect((await call('POST', path, { brandId: BRAND })).status).toBe(200);
    expect(box.rows('faq_sets')[0].status).toBe('discarded');
    expect((await call('POST', '/sets/nope/discard', { brandId: BRAND })).status).toBe(404);
  });

  it('takes 50 pages at most, on the brand’s own site', async () => {
    const pages = Array.from({ length: 51 }, (_, i) => ({ url: `${ONE}-${i}` }));
    expect((await call('POST', '/sets', { brandId: BRAND, pages })).status).toBe(400);
    const other = await call('POST', '/pages', { brandId: BRAND, url: 'https://other.example/p' });
    expect(other).toMatchObject({ status: 400, body: { code: 'other_site' } });
  });

  it('checks the person against the question’s own brand', async () => {
    const set = { id: 's', brand_id: OTHER_BRAND, page_id: 'pg', status: 'review' };
    const id = '00000000-0000-4000-8000-0000000000f1';
    box.rows('faq_sets').push(set);
    box.rows('faq_items').push({
      id,
      set_id: 's',
      brand_id: OTHER_BRAND,
      kind: 'chosen',
      position: 0,
      question: 'Is it quiet?',
    });
    assertWriter.mockImplementation(async (brand) => {
      if (brand !== BRAND) throw refused(403);
    });
    expect((await call('POST', `/questions/${id}/remove`, {})).status).toBe(403);
    expect(box.rows('faq_items')[0].kind).toBe('chosen');
    expect((await call('POST', '/questions/nope/remove', {})).status).toBe(404);
  });
});
