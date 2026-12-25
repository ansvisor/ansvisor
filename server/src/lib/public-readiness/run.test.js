import { describe, expect, it, vi } from 'vitest';
import { runRead } from './run.js';

const script = (code) => new URL(`data:text/javascript,${encodeURIComponent(code)}`);

describe('runRead', () => {
  it('reads in a thread of its own, where a private address is refused too', async () => {
    expect(await runRead('localhost')).toEqual({ status: 'failed', result: { reason: 'refused' } });
  }, 20_000);

  it('ends a page that never stops parsing', async () => {
    const answer = await runRead('x.example', { worker: script('while(true){}'), timeoutMs: 300 });
    expect(answer.result.reason).toBe('timeout');
  });

  it('answers when the thread runs out of memory or fails', async () => {
    const answer = await runRead('x.example', { worker: script('throw new Error("no")') });
    expect(answer.status).toBe('failed');
  });

  it('gives the thread none of the server’s environment', async () => {
    vi.stubEnv('SCRAPEDO_API_KEY', 'secret');
    const worker = script(
      'import { parentPort } from "node:worker_threads"; parentPort.postMessage(Object.keys(process.env));',
    );
    expect(await runRead('x.example', { worker })).toEqual([]);
    vi.unstubAllEnvs();
  });
});
