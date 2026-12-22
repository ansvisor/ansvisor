import { readFileSync } from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { publicPlanFacts } from './public-plans';

// public/plan-facts.js, the marketing site's script, run as a page runs it.
const SCRIPT = readFileSync(path.resolve(__dirname, '../../public/plan-facts.js'), 'utf8');

async function run(html: string, response: Response | Error) {
  document.documentElement.setAttribute('lang', 'en');
  document.body.innerHTML = html;
  const fetch = vi.fn(() =>
    response instanceof Error ? Promise.reject(response) : Promise.resolve(response),
  );
  vi.stubGlobal('fetch', fetch);
  new Function(SCRIPT)();
  await vi.waitFor(() => expect(fetch).toHaveBeenCalled());
  await new Promise((resolve) => setTimeout(resolve, 0));
  return fetch;
}

const text = (id: string) => document.getElementById(id)!.textContent;

afterEach(() => {
  vi.unstubAllGlobals();
  document.body.innerHTML = '';
});

describe('plan-facts.js', () => {
  it('fills each data-plan-fact from the app’s plan facts', async () => {
    const fetch = await run(
      `<span id="price" data-plan-fact="plans.growth.priceMonthly" data-plan-format="usd">$1</span>
       <span id="from" data-plan-fact="plans.enterprise.priceMonthly" data-plan-format="usd">$1</span>
       <span id="prompts" data-plan-fact="plans.growth.promptLocations">0</span>
       <span id="engines" data-plan-fact="plans.starter.engines">x</span>
       <span id="count" data-plan-fact="plans.growth.engines" data-plan-format="count">x</span>
       <span id="days" data-plan-fact="trial.days">x</span>
       <span id="de" data-plan-fact="plans.enterprise.promptLocations" data-plan-locale="de">x</span>`,
      Response.json(publicPlanFacts({})),
    );
    expect(fetch).toHaveBeenCalledWith('https://app.ansvisor.com/api/public/plans', {
      credentials: 'omit',
    });
    expect(text('price')).toBe('$249');
    expect(text('from')).toBe('$1,999');
    expect(text('prompts')).toBe('250');
    expect(text('engines')).toBe('ChatGPT and Gemini');
    expect(text('count')).toBe('5');
    expect(text('days')).toBe('7');
    expect(text('de')).toBe('3.000');
  });

  it('keeps the page’s own text when the facts can’t be read or name nothing', async () => {
    await run(
      `<span id="a" data-plan-fact="plans.growth.priceMonthly">$249</span>`,
      new Error('offline'),
    );
    expect(text('a')).toBe('$249');
    await run(
      `<span id="b" data-plan-fact="plans.pro.priceMonthly">$99</span>`,
      Response.json(publicPlanFacts({})),
    );
    expect(text('b')).toBe('$99');
    await run(
      `<span id="c" data-plan-fact="trial.days">7</span>`,
      new Response('nope', { status: 500 }),
    );
    expect(text('c')).toBe('7');
  });
});
