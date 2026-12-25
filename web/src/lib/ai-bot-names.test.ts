import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { AI_BOT_COMPANIES, AI_BOT_NAMES, AI_BOT_TYPES, BOT_TYPES, botName } from './ai-bot-names';

/** Every bot on the server's list (AT-010) has a name in the report (AT-011). */

const list = JSON.parse(
  readFileSync(join(__dirname, '../../../server/src/lib/ai-bots.json'), 'utf8'),
) as { bots: { key: string; name: string; type: string; operator: string }[] };

describe('AI bot names', () => {
  it('names and types every bot on the list as the list does', () => {
    for (const bot of list.bots) {
      expect(AI_BOT_NAMES[bot.key]).toBe(bot.name);
      expect(BOT_TYPES).toContain(bot.type);
      expect(AI_BOT_TYPES[bot.key]).toBe(bot.type);
      expect(AI_BOT_COMPANIES[bot.key]).toBe(bot.operator);
    }
    expect(Object.keys(AI_BOT_NAMES)).toHaveLength(list.bots.length);
    expect(Object.keys(AI_BOT_TYPES)).toHaveLength(list.bots.length);
    expect(botName('newbot')).toBe('newbot');
  });
});
