import { readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { planFactMismatches } from './plan-fact-check';
import { publicPlanFacts } from './public-plans';

const facts = publicPlanFacts({});
const said = (text: string) =>
  planFactMismatches(text, facts).map((m) => `${m.fact} ${m.said}→${m.expected}`);

describe('planFactMismatches', () => {
  it('passes what config/plans.ts says', () => {
    expect(
      said(
        [
          'Ansvisor Cloud starts from $49 a month.',
          'Starter is $49 a month, or $39 a month billed annually, with a 7-day free trial.',
          'Growth tracks ChatGPT, Gemini, Google AI Overviews, Google AI Mode and Bing AI Mode: 250 prompt locations a day for $249 a month.',
          'Growth covers four brands with 250 prompts on five AI platforms.',
          'Five AI platforms included on Growth.',
          'Enterprise starts at $1,999 a month with 3,000 prompt locations.',
          'It starts as Growth’s trial: until you add a card, it tracks up to 25 prompts for one brand on three engines.',
          'The trial lasts 7 days and needs no card.',
        ].join('\n'),
      ),
    ).toEqual([]);
  });

  it('catches a plan’s wrong price, prompt locations, brands or engines', () => {
    expect(
      said(
        [
          'Growth is $199 a month.',
          'Starter is $49 a month, or $45 a month billed annually.',
          'Growth costs $2,000 a year.',
          'Starter tracks 100 prompts on 3 platforms.',
          'Growth covers 5 brands.',
          'Six AI platforms included on Growth.',
        ].join('\n'),
      ),
    ).toEqual([
      'plans.growth.priceMonthly 199→249',
      'plans.starter.priceAnnual/12 45→39',
      'plans.growth.priceAnnual 2,000→2390',
      'plans.starter.promptLocations 100→50',
      'plans.starter.engineCount 3→2',
      'plans.growth.brands 5→4',
      'plans.growth.engineCount Six→5',
    ]);
  });

  it('catches the trial’s wrong length, prompts or card', () => {
    expect(
      said(
        [
          'Start your 14-day free trial.',
          'The free trial covers 50 prompts on ChatGPT and Gemini.',
          'The free trial requires a credit card.',
        ].join('\n'),
      ),
    ).toEqual([
      'trial.days 14→7',
      'trial.promptLocations 50→25',
      'trial.withoutCard trial requires a credit card→starts without a card',
    ]);
  });

  it('reads the lowest price only where it is said of Ansvisor’s plans', () => {
    expect(said('Ansvisor plans start from $29 a month.')).toEqual(['priceFrom 29→49']);
    expect(said('An admin can set it from $10 a month to $10,000.')).toEqual([]);
    expect(said('It starts at $250 a month; an admin can change it.')).toEqual([]);
  });

  it('takes Enterprise’s numbers as where a contract starts', () => {
    expect(said('Enterprise tracks 10,000 prompt locations on six AI platforms.')).toEqual([]);
    expect(said('Enterprise starts at $999 a month.')).toEqual([
      'plans.enterprise.priceMonthly 999→1999',
    ]);
  });

  it('leaves alone what isn’t a plan’s allowance', () => {
    expect(
      said(
        [
          'On Growth and up, the operator picks which agents to run on one brand.',
          'If the trial needs a card that day, the choice below opens instead.',
          'ChatGPT Ads tracking is a $45 add-on on Growth, which covers 100 prompts.',
          'Start a 7-day free trial and track your first 20 prompts.',
          'Enterprise-only tools, fully managed, from $49 a month.',
          'Then $24.50 for your first month, then $49/month.',
          'A brand tracking 30 prompts daily across 4 AI engines costs ~$5–15/month.',
          'growth in 3 AI platforms',
        ].join('\n'),
      ),
    ).toEqual([]);
  });

  it('gives the line, and skips code blocks', () => {
    const found = planFactMismatches(
      ['# Plans', '', '```', 'Growth is $1 a month.', '```', 'Growth is $1 a month.'].join('\n'),
      facts,
    );
    expect(found).toHaveLength(1);
    expect(found[0]).toMatchObject({ line: 6, sentence: 'Growth is $1 a month.' });
  });

  it('reads through links and emphasis', () => {
    expect(said('**Growth** is [$199 a month](https://www.ansvisor.com/pricing).')).toEqual([
      'plans.growth.priceMonthly 199→249',
    ]);
  });
});

// help/, docs/ and the README say what config/plans.ts says. When a plan
// changes there, change these pages in the same pull request.
const ROOT = path.resolve(__dirname, '../../..');
function files(dir: string, exts: string[]): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) return files(full, exts);
    return exts.some((ext) => name.endsWith(ext)) ? [full] : [];
  });
}

describe('plan facts in help/, docs/ and the README', () => {
  it('match config/plans.ts', () => {
    const pages = [
      ...files(path.join(ROOT, 'help'), ['.md']),
      ...files(path.join(ROOT, 'docs'), ['.md', '.mdx']),
      path.join(ROOT, 'README.md'),
    ];
    expect(pages.length).toBeGreaterThan(100);
    const wrong = pages.flatMap((page) =>
      planFactMismatches(readFileSync(page, 'utf8'), facts).map(
        (m) =>
          `${path.relative(ROOT, page)}:${m.line} says ${m.said} for ${m.fact}; config/plans.ts says ${m.expected}`,
      ),
    );
    expect(wrong).toEqual([]);
  });
});
