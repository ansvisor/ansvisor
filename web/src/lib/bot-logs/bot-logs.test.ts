// @vitest-environment node
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { createLineReader, type LogRequest } from './lines';
import { readBotLog } from './read-file';
import { createBotLog, matchBot, pageOf, type BotLogReport } from './report';
import { sampleLog } from './sample';

/** The free log checker's reader (#3837), beside the server's reader of an uploaded log. */

const SERVER = join(__dirname, '../../../../server/src/lib');
const fixture = (name: string) => readFileSync(join(SERVER, '__fixtures__/bot-logs', name), 'utf8');

type ServerRead = (text: string) => Promise<{
  records: number;
  requests: { userAgent: string; url: string; status: unknown; at: string }[];
}>;
let readUploadBody: ServerRead;
beforeAll(async () => {
  const file = join(SERVER, 'bot-log-formats.js');
  ({ readUploadBody } = (await import(/* @vite-ignore */ file)) as {
    readUploadBody: ServerRead;
  });
});

const line = (page: string, agent: string, status: number, minute = 0) =>
  `203.0.113.9 - - [04/Nov/2026:09:${String(minute).padStart(2, '0')}:00 +0000] "GET ${page} HTTP/1.1" ${status} 10 "-" "Mozilla/5.0 (compatible; ${agent}/1.0)"`;
const report = (...lines: string[]): BotLogReport => {
  const log = createBotLog();
  log.push(lines.join('\n'));
  return log.end();
};
const read = (content: BlobPart, options?: Parameters<typeof readBotLog>[1]) =>
  readBotLog(new Blob([content]), options);
const problem = (content: BlobPart) =>
  read(content).then(
    () => 'read',
    (err: { problem: string }) => err.problem,
  );

const MIXED = ['combined-log.txt', 'log-lines.jsonl', 'caddy.jsonl', 'iis-w3c.txt'];

describe('a log’s lines, as the server reads an uploaded one', () => {
  it.each([
    ...['combined-log.txt', 'common-log.txt', 'iis-w3c.txt', 'caddy.jsonl', 'log-lines.jsonl'].map(
      (name) => [name, () => fixture(name)] as const,
    ),
    ['all of them in one file', () => MIXED.map(fixture).join('\n')] as const,
    [
      'Windows line endings',
      () => MIXED.map(fixture).join('\n').replace(/\r?\n/g, '\r\n'),
    ] as const,
    ['the example', sampleLog] as const,
  ])('%s', async (_, content) => {
    const text = content();
    const server = await readUploadBody(text);
    const readLine = createLineReader();
    const lines = text.split('\n').filter((l) => l.trim());
    const own = lines
      .map((l) => readLine(l.trim()))
      .filter((r): r is LogRequest => r?.at !== undefined && r.userAgent !== undefined);
    expect(lines).toHaveLength(server.records);
    expect(
      own.map((r) => ({ ...r, url: pageOf(r.url!), at: new Date(r.at!).toISOString() })),
    ).toEqual(
      server.requests.map((r) => ({
        userAgent: r.userAgent,
        url: pageOf(r.url),
        status: Number(r.status),
        at: r.at,
      })),
    );
  });

  it('matches bots by the server’s list, each name on its own', () => {
    const { bots } = JSON.parse(readFileSync(join(SERVER, 'ai-bots.json'), 'utf8')) as {
      bots: { key: string; userAgent: string }[];
    };
    for (const { key, userAgent } of bots) {
      expect(matchBot(`Mozilla/5.0 (compatible; ${userAgent}/1.0; +https://x.example)`)).toBe(key);
      expect(matchBot(userAgent.toLowerCase())).toBe(key);
      expect(matchBot(`My${userAgent}`)).toBeNull();
      expect(matchBot(`${userAgent}-Fake`)).toBeNull();
    }
    expect(matchBot('Mozilla/5.0 (compatible; Googlebot/2.1)')).toBeNull();
  });

  it('keys a page as the AI bot report does', () => {
    expect(pageOf('https://www.brewline.example/Shop/?ref=ai#top')).toBe('/shop');
    expect(pageOf('/caf%C3%A9/')).toBe('/café');
    expect(pageOf('/bad%E0%A4%A')).toBe('/bad%e0%a4%a');
    expect(pageOf('https://brewline.example')).toBe('/');
    expect(pageOf('/go?to=https://a.example/b')).toBe('/go');
  });
});

describe('what the log says', () => {
  it('counts bots, pages and answers, and never an address of a visitor', () => {
    const out = report(
      line('/', 'GPTBot', 200),
      line('/', 'ChatGPT-User', 200, 1),
      line('/a?email=x@y.example', 'ChatGPT-User', 301, 2),
      line('/a', 'Safari', 200, 3),
      line('/a', 'GPTBot', 400, 4),
    );
    expect(out).toMatchObject({ lines: 5, hits: 4, stuck: [], stuckPages: 0 });
    expect(out.bots.map((b) => [b.bot, b.pages, b.hits, b.errors])).toEqual([
      ['gptbot', 2, 2, 0],
      ['chatgpt-user', 2, 2, 0],
    ]);
    expect(out.pages).toEqual([
      { page: '/', hits: 2, byType: { user: 1, search: 0, training: 1 } },
      { page: '/a', hits: 2, byType: { user: 1, search: 0, training: 1 } },
    ]);
    expect(out.answers).toEqual([
      { answer: 'opened', hits: 2, codes: [200] },
      { answer: 'redirected', hits: 1, codes: [301] },
      { answer: 'other', hits: 1, codes: [400] },
    ]);
    expect(new Date(out.to).toISOString()).toBe('2026-11-04T09:04:00.000Z');
    expect(JSON.stringify(out)).not.toMatch(/203\.0\.113|x@y/);
  });

  it('puts the errors a person met first, one row a page and type', () => {
    const out = report(
      line('/a', 'GPTBot', 403),
      line('/a', 'GPTBot', 403),
      line('/b', 'ChatGPT-User', 403, 1),
      line('/b', 'Claude-User', 429, 2),
      line('/c', 'OAI-SearchBot', 503),
    );
    expect(out.stuck).toEqual([
      {
        page: '/b',
        type: 'user',
        kind: 'blocked',
        status: 429,
        hits: 2,
        bots: ['chatgpt-user', 'claude-user'],
      },
      { page: '/c', type: 'search', kind: 'server', status: 503, hits: 1, bots: ['oai-searchbot'] },
      { page: '/a', type: 'training', kind: 'blocked', status: 403, hits: 2, bots: ['gptbot'] },
    ]);
    expect(out.stuckPages).toBe(3);
  });

  it('leaves out a page the same type of bot opened later, and files a site may not have', () => {
    const out = report(
      line('/fixed', 'ChatGPT-User', 403),
      line('/fixed', 'Claude-User', 200, 5),
      line('/moved', 'GPTBot', 404),
      line('/moved', 'ClaudeBot', 301, 5),
      line('/still', 'GPTBot', 404),
      line('/still', 'OAI-SearchBot', 200, 5),
      line('/broke', 'GPTBot', 200),
      line('/broke', 'GPTBot', 500, 5),
      line('/llms.txt', 'GPTBot', 404),
      line('/.well-known/mcp.json', 'GPTBot', 404),
      line('/robots.txt', 'GPTBot', 403),
    );
    expect(out.stuck.map((s) => s.page).sort()).toEqual(['/broke', '/robots.txt', '/still']);
    expect(out.visits.filter((v) => v.stuck).map((v) => v.page)).toHaveLength(3);
  });

  it('says a request came without a status', () => {
    const out = report('{"user_agent":"GPTBot/1.2","url":"/a","time":1793783000}');
    expect(out.answers).toEqual([{ answer: 'none', hits: 1, codes: [] }]);
  });
});

describe('a file read a piece at a time', () => {
  it('reads the example as the mockup shows it, plain or gzipped', async () => {
    const plain = (await read(sampleLog()))!;
    expect(plain).toMatchObject({ lines: 2193, hits: 593, stuckPages: 7 });
    expect(plain.bots).toHaveLength(8);
    expect(await read(new Uint8Array(gzipSync(sampleLog())))).toEqual(plain);
  });

  it('counts the same wherever a piece ends, a letter in two included', () => {
    const log = createBotLog();
    const text = `${line('/café', 'GPTBot', 200)}\r\n${line('/b', 'ClaudeBot', 404)}`;
    for (const letter of text) log.push(letter);
    expect(log.end()).toEqual(report(...text.split('\r\n')));
  });

  it('skips a line that never ends, and reads the next', () => {
    const log = createBotLog();
    for (let i = 0; i < 5; i++) log.push('x'.repeat(300_000));
    log.push(`x\n${line('/a', 'GPTBot', 200)}`);
    expect(log.end()).toMatchObject({ lines: 2, hits: 1 });
  });

  it('says why a file has nothing to say', async () => {
    expect(await problem('')).toBe('empty');
    expect(await problem('\n \n')).toBe('empty');
    expect(await problem('%PDF-1.7\nnot a log')).toBe('notLog');
    expect(await problem('{"id":"BL-01","title":"Mug"}')).toBe('notLog');
    expect(await problem(fixture('common-log.txt'))).toBe('noNames');
    expect(await problem(new Uint8Array([0x50, 0x4b, 3, 4]))).toBe('compressed');
    expect(await problem(new Uint8Array(gzipSync(sampleLog())).slice(0, 900))).toBe('compressed');
    // Another kind of file is given up on early, however long it is.
    const log = createBotLog();
    expect(() => log.push('nope\n'.repeat(20_001))).toThrow('notLog');
  });

  it('gives the page its turns in a large file, and stops when asked', async () => {
    const large = Array.from({ length: 60 }, sampleLog).join('\n');
    const progress = vi.fn();
    expect(await read(large, { onProgress: progress })).toMatchObject({ hits: 593 * 60 });
    expect(progress).toHaveBeenCalled();
    const parts = progress.mock.calls.map(([p]) => p.read as number);
    expect(parts).toEqual([...parts].sort((a, b) => a - b));

    const stop = new AbortController();
    expect(await read(large, { signal: stop.signal, onProgress: () => stop.abort() })).toBeNull();
  });
});
