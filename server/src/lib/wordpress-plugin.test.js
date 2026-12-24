import { readFileSync } from 'fs';
import { describe, expect, it } from 'vitest';
import { readSenderBody } from './bot-log-formats.js';

/** The WordPress plugin (#2169): its bot list and the batch it posts as a webhook sender. */
const plugin = readFileSync(
  new URL('../../../integrations/wordpress/ansvisor-ai-bots/ansvisor-ai-bots.php', import.meta.url),
  'utf8',
);
const bots = JSON.parse(readFileSync(new URL('./ai-bots.json', import.meta.url), 'utf8')).bots;

describe('WordPress plugin (#2169)', () => {
  it('lists the same user agents as ai-bots.json', () => {
    const list = /function ansvisor_ai_bots_user_agents\(\)[\s\S]*?array\(([\s\S]*?)\)/.exec(
      plugin,
    );
    const tokens = [...list[1].matchAll(/'([^']+)'/g)].map((m) => m[1]);
    expect(tokens).toEqual(bots.map((bot) => bot.userAgent));
  });

  it('posts a batch the webhook reader takes as requests', async () => {
    const batch = [
      {
        user_agent: 'Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; GPTBot/1.2)',
        ip: '20.171.207.12',
        url: 'https://www.example.com/pricing/',
        status: 200,
        time: '2026-12-16T09:15:02+00:00',
      },
    ];
    const read = await readSenderBody('log_webhook', Buffer.from(JSON.stringify(batch)));
    expect(read.requests).toEqual([
      {
        userAgent: batch[0].user_agent,
        ip: '20.171.207.12',
        url: 'https://www.example.com/pricing/',
        status: 200,
        at: '2026-12-16T09:15:02.000Z',
        country: undefined,
      },
    ]);
  });
});
