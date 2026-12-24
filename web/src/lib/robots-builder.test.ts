import { describe, expect, it } from 'vitest';
import {
  ROBOTS_BOTS,
  ROBOTS_BUILDER_MARKER,
  auditAccess,
  buildRobots,
  parseRobots,
  robotsAccess,
} from './robots-builder';

/** Every bot blocked except those named. */
function blockAllBut(...allowed: string[]) {
  return Object.fromEntries(
    ROBOTS_BOTS.map((b) => [b.key, allowed.includes(b.key) ? 'allowed' : 'blocked']),
  ) as Record<string, 'allowed' | 'blocked'>;
}

const TRAINING_BLOCKED = Object.fromEntries(
  ROBOTS_BOTS.map((b) => [b.key, b.type === 'training' ? 'blocked' : 'allowed']),
) as Record<string, 'allowed' | 'blocked'>;

describe('ROBOTS_BOTS', () => {
  it('has every bot on the list and Google-Extended, each with a type', () => {
    const keys = ROBOTS_BOTS.map((b) => b.key);
    expect(keys).toEqual(expect.arrayContaining(['gptbot', 'oai-searchbot', 'google-extended']));
    expect(new Set(keys).size).toBe(keys.length);
    for (const bot of ROBOTS_BOTS) {
      expect(['training', 'search', 'user']).toContain(bot.type);
      expect(bot.token).toMatch(/^[A-Za-z-]+$/);
    }
  });
});

describe('parseRobots', () => {
  it('shares a group between consecutive user-agent lines, skipping comments', () => {
    const { groups } = parseRobots(
      [
        '# Our rules',
        'User-agent: GPTBot/1.1 # OpenAI',
        'User-agent: Bingbot',
        'Disallow: /private # keep out',
        'Crawl-delay: 5',
        '',
        'User-agent: *',
        'Allow: /',
      ].join('\n'),
    );
    expect(groups.map((g) => ({ agents: g.agents, rules: g.rules }))).toEqual([
      { agents: ['gptbot', 'bingbot'], rules: ['Disallow: /private', 'Crawl-delay: 5'] },
      { agents: ['*'], rules: ['Allow: /'] },
    ]);
  });

  it('starts a new group after rules, and reads CRLF and a BOM', () => {
    const { groups } = parseRobots(
      '﻿User-agent: a\r\nDisallow: /x\r\nUser-agent: b\r\nDisallow: /y\r\n',
    );
    expect(groups.map((g) => g.agents)).toEqual([['a'], ['b']]);
  });
});

describe('robotsAccess', () => {
  it("reads a bot's own group first, else the * group", () => {
    const access = robotsAccess(
      [
        'User-agent: *',
        'Disallow: /',
        '',
        'User-agent: OAI-SearchBot',
        'User-agent: PerplexityBot',
        'Allow: /',
      ].join('\n'),
    );
    expect(access['oai-searchbot']).toBe('allowed');
    expect(access.perplexitybot).toBe('allowed');
    expect(access.gptbot).toBe('blocked');
    expect(access['google-extended']).toBe('blocked');
  });

  it('lets every bot in with no file, and "Allow: /" wins a tie', () => {
    expect(Object.values(robotsAccess('')).every((v) => v === 'allowed')).toBe(true);
    expect(robotsAccess('User-agent: GPTBot\nDisallow: /\nAllow: /').gptbot).toBe('allowed');
  });
});

describe('auditAccess', () => {
  it("keeps the audit's verdicts for known bots only", () => {
    expect(
      auditAccess([
        { key: 'gptbot', robots: 'blocked' },
        { key: 'google-extended', robots: 'allowed' },
        { key: 'somebot', robots: 'blocked' },
      ]),
    ).toEqual({ gptbot: 'blocked', 'google-extended': 'allowed' });
  });
});

describe('buildRobots', () => {
  it('writes only the AI groups when there is no file', () => {
    const out = buildRobots('', TRAINING_BLOCKED);
    expect(out.startsWith(`${ROBOTS_BUILDER_MARKER}\n`)).toBe(true);
    expect(out).toContain(
      [
        'User-agent: OAI-SearchBot',
        'User-agent: ChatGPT-User',
        'User-agent: Claude-SearchBot',
        'User-agent: Claude-User',
        'User-agent: PerplexityBot',
        'User-agent: Perplexity-User',
        'User-agent: DuckAssistBot',
        'User-agent: MistralAI-Index',
        'User-agent: MistralAI-User',
        'Allow: /',
      ].join('\n'),
    );
    expect(out).toContain(
      [
        'User-agent: GPTBot',
        'User-agent: ClaudeBot',
        'User-agent: Google-Extended',
        'Disallow: /',
      ].join('\n'),
    );
    // Groups in the first bot's order, and one line break at the end.
    expect(out.indexOf('User-agent: GPTBot')).toBeLessThan(
      out.indexOf('User-agent: OAI-SearchBot'),
    );
    expect(out.endsWith('Allow: /\n')).toBe(true);
  });

  it('keeps every non-AI line and replaces only the AI groups', () => {
    const existing = [
      '# Site rules',
      'User-agent: *',
      'Disallow: /admin',
      '',
      '# Block OpenAI',
      'User-agent: GPTBot',
      'Disallow: /',
      '',
      'User-agent: Googlebot',
      'Disallow: /tmp',
      '',
      'Sitemap: https://example.com/sitemap.xml',
    ].join('\n');
    const out = buildRobots(existing, TRAINING_BLOCKED);
    const [body, section] = out.split(ROBOTS_BUILDER_MARKER);
    expect(body).toBe(
      [
        '# Site rules',
        'User-agent: *',
        'Disallow: /admin',
        '',
        'User-agent: Googlebot',
        'Disallow: /tmp',
        '',
        'Sitemap: https://example.com/sitemap.xml',
        '',
        '',
      ].join('\n'),
    );
    expect(body).not.toContain('GPTBot');
    expect(body).not.toContain('Block OpenAI');
    // Bots let in follow the * group's rules, now naming them.
    expect(section).toContain('User-agent: MistralAI-User\nDisallow: /admin');
    expect(section).toContain('User-agent: Google-Extended\nDisallow: /');
  });

  it('takes an AI bot out of a shared group and keeps the others in it', () => {
    const existing = ['User-agent: Bingbot', 'User-agent: GPTBot', 'Disallow: /private'].join('\n');
    const out = buildRobots(existing, {});
    expect(out.split(ROBOTS_BUILDER_MARKER)[0]).toBe('User-agent: Bingbot\nDisallow: /private\n\n');
    // Let in, GPTBot keeps its own rules.
    expect(out).toContain('User-agent: GPTBot\nDisallow: /private');
  });

  it('lets a bot in with "Allow: /" when * keeps everything out', () => {
    const out = buildRobots('User-agent: *\nDisallow: /', blockAllBut('oai-searchbot'));
    expect(out).toContain('User-agent: OAI-SearchBot\nAllow: /');
    expect(out.startsWith('User-agent: *\nDisallow: /\n\n')).toBe(true);
  });

  it("replaces a bot's own full block when it is let in", () => {
    const out = buildRobots('User-agent: ClaudeBot\nDisallow: /', {});
    expect(out).not.toContain('User-agent: ClaudeBot\nDisallow: /');
    expect(robotsAccess(out).claudebot).toBe('allowed');
    expect(out).toContain('User-agent: Google-Extended\nAllow: /');
  });

  it('matches agents in any case and with a version', () => {
    const out = buildRobots('user-agent: gptbot/1.2\ndisallow: /', {});
    expect(out.startsWith(ROBOTS_BUILDER_MARKER)).toBe(true);
  });

  it('replaces its own earlier output instead of adding a second copy', () => {
    const once = buildRobots('User-agent: *\nDisallow: /admin', TRAINING_BLOCKED);
    const twice = buildRobots(once, TRAINING_BLOCKED);
    expect(twice).toBe(once);
    expect(twice.split(ROBOTS_BUILDER_MARKER)).toHaveLength(2);
  });

  it('reads the file it writes as chosen', () => {
    const choices = blockAllBut('perplexitybot', 'chatgpt-user');
    const out = buildRobots('User-agent: *\nAllow: /\n', choices);
    expect(robotsAccess(out)).toEqual(choices);
  });
});
