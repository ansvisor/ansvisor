import { describe, expect, it, vi } from 'vitest';
import { readFile } from 'node:fs/promises';
import { promisify } from 'node:util';
import { execFile } from 'node:child_process';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { fileURLToPath } from 'node:url';
import { auditHtml } from '../../../../packages/audit/index.js';
import { auditContextOf } from './html-context.js';
import { runSignals } from './engine.js';
import { scoreAudit } from './scorer.js';
import { signalsByKey } from './rubric.js';
import { FIXTURE, frame } from './audit-fixture.js';

const run = promisify(execFile);
const cli = fileURLToPath(new URL('../../../../packages/audit/cli.js', import.meta.url));
const fixture = fileURLToPath(
  new URL('../__fixtures__/page-import/landing-page.html', import.meta.url),
);
describe('offline audit package', () => {
  it('agrees with the server on the coffee and landing page fixtures without fetching', async () => {
    const fetcher = vi
      .spyOn(globalThis, 'fetch')
      .mockRejectedValue(new Error('unexpected network'));
    try {
      for (const html of [frame(FIXTURE), await readFile(fixture, 'utf8')]) {
        const input = {
          url: 'https://example.com/page',
          html,
          robotsTxt: 'User-agent: *\nDisallow: /',
          llmsTxt: '# Example',
        };
        const signals = await runSignals(auditContextOf({ ...input, statusCode: 200 }));
        const report = await auditHtml(input);
        expect(report).toMatchObject(scoreAudit(signals));
        expect(report.signals.map((s) => s.key).sort()).toEqual(Object.keys(signalsByKey).sort());
        for (const signal of signals)
          expect(report.signals.find((s) => s.key === signal.key)).toMatchObject(signal);
        for (const key of ['brand-entity', 'direct-answer', 'no-js-content'])
          expect(report.signals.find((s) => s.key === key)).toMatchObject({
            status: 'na',
            score: null,
            evidence: { note: expect.any(String) },
          });
      }
      expect(fetcher).not.toHaveBeenCalled();
    } finally {
      fetcher.mockRestore();
    }
  });
  it('distinguishes unavailable site context from a known missing file', async () => {
    const input = { url: 'https://example.com/', html: frame(FIXTURE) };
    for (const [llmsTxt, status] of [
      [undefined, 'na'],
      [null, 'fail'],
      ['', 'fail'],
      ['# Site', 'pass'],
    ]) {
      const report = await auditHtml({ ...input, llmsTxt });
      expect(report.signals.find((s) => s.key === 'llms-txt-presence').status).toBe(status);
    }
  });
  it('rejects bad input', async () => {
    await expect(auditHtml({ url: 'file:///tmp/test', html: '' })).rejects.toThrow(/http/);
    await expect(auditHtml({ url: 'https://example.com' })).rejects.toThrow(/html/);
  });
  it('prints JSON for a file, preserves the report on threshold failure and rejects invalid flags', async () => {
    const args = [cli, fixture, '--json', '--min-score'];
    const { stdout } = await run(process.execPath, [...args, '0']);
    const report = JSON.parse(stdout);
    expect(report.signals.find((s) => s.key === 'llms-txt-presence')).toMatchObject({
      status: 'na',
      score: null,
      evidence: { note: expect.stringContaining('llms.txt') },
    });
    expect(report).toMatchObject(scoreAudit(report.signals));
    expect(report.totalScore).toBeGreaterThan(0);
    await expect(run(process.execPath, [...args, '100'])).rejects.toMatchObject({
      code: 1,
      stdout,
    });
    await expect(run(process.execPath, [...args, '101'])).rejects.toMatchObject({ code: 2 });
  });
  it('reads only the page and its two site files, tolerating absent files and refusing a failed page', async () => {
    const urls = [];
    const server = createServer((req, res) => {
      urls.push(req.url);
      if (req.url === '/page') res.end('<link rel="canonical" href="/other"><h1>Example</h1>');
      else if (req.url === '/robots.txt') res.end('User-agent: *\nAllow: /');
      else {
        res.statusCode = 404;
        res.end();
      }
    });
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    try {
      const origin = 'http://127.0.0.1:' + server.address().port;
      const { stdout } = await run(process.execPath, [cli, origin + '/page']);
      expect(stdout).toContain('Total');
      expect(urls.sort()).toEqual(['/llms.txt', '/page', '/robots.txt']);
      await expect(run(process.execPath, [cli, origin + '/missing'])).rejects.toMatchObject({
        code: 2,
        stderr: expect.stringContaining('404'),
      });
    } finally {
      server.close();
    }
  });
});
