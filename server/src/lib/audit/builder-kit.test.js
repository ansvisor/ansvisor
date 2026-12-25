import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { evaluateAgentReadiness, READINESS_BOTS } from './agent-readiness.js';
import { robotsAllows } from './google-eligibility.js';
import { auditContextOf } from './html-context.js';
import { signalsByKey } from './rubric.js';
import { aiBotAccess } from './signals/trust.js';
import {
  AI_BUILDERS,
  CODING_AGENTS,
  READ_ON,
  SITE_BUILDERS,
} from '../../../../builder-kit/builders.mjs';
import { kitFiles, outOfDate, promptFor, rulesFileFor } from '../../../../builder-kit/generate.mjs';
import { LEFT_OUT, ROBOTS_TXT, RULES, SETTINGS } from '../../../../builder-kit/rules.mjs';

/**
 * The AI search kit (builder-kit/, #3847): every version comes from one
 * source, and its rules are the audit's own checks. These tests fail when a
 * written file is out of date or the audit's checks change, so the kit is
 * updated in the same pull request.
 */

const repo = (file) => readFileSync(new URL(`../../../../${file}`, import.meta.url), 'utf8');
const readiness = JSON.parse(repo('server/src/lib/audit/agent-readiness.json'));
const readinessChecks = Object.entries(readiness.levels).flatMap(([level, checks]) =>
  checks.map((check) => `${level}/${check}`),
);
const files = kitFiles();
const named = RULES.flatMap((rule) => rule.checks);

describe('the written files', () => {
  it('are up to date (run: node builder-kit/generate.mjs)', () => {
    expect(outOfDate()).toEqual({ stale: [], extra: [] });
  });

  it('have every docs page in the docs menu', () => {
    const { navigation } = JSON.parse(repo('docs/mint.json'));
    const pages = navigation.find((g) => g.group === 'AI search kit').pages;
    const written = [...files.keys()].filter((f) => f.endsWith('.mdx'));
    expect(pages.map((p) => `docs/${p}.mdx`).sort()).toEqual(written.sort());
  });
});

describe('the rules', () => {
  it('name only checks the audit has', () => {
    const known = new Set([...Object.keys(signalsByKey), ...readinessChecks]);
    expect(named.filter((check) => !known.has(check))).toEqual([]);
  });

  it('cover every check, or leave it out with a reason', () => {
    const covered = new Set([...named, ...Object.keys(LEFT_OUT)]);
    // Whether the live site answers bots is the host's to decide, seen only once it is published.
    covered.add('reachable/answers');
    const all = [...Object.keys(signalsByKey), ...readinessChecks];
    expect(all.filter((check) => !covered.has(check))).toEqual([]);
    expect(
      Object.keys(LEFT_OUT).filter((key) => named.includes(key) || !signalsByKey[key]),
    ).toEqual([]);
  });

  it('have a robots.txt that lets every answer bot in', () => {
    for (const bot of READINESS_BOTS) {
      expect(robotsAllows(ROBOTS_TXT, bot, '/pricing').allowed, bot).toBe(true);
    }
    const ctx = auditContextOf({
      url: 'https://www.example.com/',
      html: '<p>Hello</p>',
      statusCode: 200,
      robotsTxt: ROBOTS_TXT,
    });
    expect(aiBotAccess.evaluate(ctx).status).toBe('pass');
    const reachable = evaluateAgentReadiness(ctx).levels.find((l) => l.key === 'reachable');
    expect(reachable.checks.find((c) => c.key === 'robots').code).toBe('robots_ok');
  });
});

describe('each version', () => {
  it("fits its builder's own limit", () => {
    // Lovable's project instructions hold 10,000 characters.
    const lovable = AI_BUILDERS.find((b) => b.id === 'lovable');
    expect(promptFor(lovable).length).toBeLessThan(10_000);
    for (const coder of CODING_AGENTS) {
      // Codex reads 32 KiB of AGENTS.md files together, the project's own included.
      expect(rulesFileFor(coder).length, coder.id).toBeLessThan(10_000);
    }
  });

  it('says what the builder cannot do, with a source for every claim', () => {
    expect(READ_ON).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    for (const builder of [...AI_BUILDERS, ...SITE_BUILDERS]) {
      expect(builder.limits.length, builder.id).toBeGreaterThan(0);
      const sourced = [...builder.limits, ...Object.values(builder.settings ?? {})];
      for (const { text, source } of sourced) expect(source, text).toMatch(/^https:\/\//);
    }
    for (const coder of CODING_AGENTS) {
      expect(coder.limit, coder.id).toBeTruthy();
      expect(coder.source, coder.id).toMatch(/^https:\/\//);
    }
  });

  it('gives a site builder only settings the checklist knows', () => {
    for (const builder of SITE_BUILDERS) {
      expect(Object.keys(builder.settings).filter((key) => !SETTINGS[key])).toEqual([]);
    }
  });

  it('ends with the free check, the robots.txt builder and Ansvisor', () => {
    for (const [file, text] of files) {
      if (!file.endsWith('.mdx')) continue;
      expect(text, file).toContain('https://app.ansvisor.com/tools/agent-readiness');
      expect(text, file).toContain('https://app.ansvisor.com/tools/robots-txt-builder');
      expect(text, file).toContain('/guides/site-audit');
    }
  });

  it('never offers llms.txt', () => {
    for (const [file, text] of files) expect(text, file).not.toMatch(/llms\.txt/i);
  });

  it('has valid JSON-LD to paste', () => {
    for (const { id, pasteSchema } of SITE_BUILDERS) {
      const text = files.get(`docs/guides/ai-search-kit/${id}.mdx`);
      const block = text.match(/<script type="application\/ld\+json">\n([\s\S]*?)\n<\/script>/);
      expect(Boolean(block), id).toBe(Boolean(pasteSchema));
      if (block) expect(JSON.parse(block[1])['@graph']).toHaveLength(2);
    }
  });
});
