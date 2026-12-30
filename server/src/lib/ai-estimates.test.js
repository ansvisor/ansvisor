import { afterEach, describe, expect, it, vi } from 'vitest';

// The model choice reads no rows.
vi.mock('../config/supabase.js', () => ({ default: {} }));

const { aiEstimateCosts } = await import('./ai-estimates.js');
const { generationCostUsd } = await import('./improve-cost.js');

afterEach(() => vi.unstubAllEnvs());

describe('aiEstimateCosts', () => {
  it('prices Write this as a brief read, a page written and its searches, on the models that run them', () => {
    vi.stubEnv('CONTENT_READ_MODEL', 'anthropic/claude-haiku-5-5');
    vi.stubEnv('CONTENT_WRITE_MODEL', 'anthropic/claude-sonnet-5-5');
    const { writeThis } = aiEstimateCosts();
    const brief = generationCostUsd('anthropic/claude-haiku-5-5', {
      inputTokens: 12_000,
      outputTokens: 3_000,
    });
    const page = generationCostUsd('anthropic/claude-sonnet-5-5', {
      inputTokens: 20_000,
      outputTokens: 8_000,
    });
    expect(writeThis).toBeCloseTo(brief + page + 0.05, 6);
    // About 3% of Starter's $5: what its dialog says.
    expect((writeThis * 100) / 5).toBeGreaterThan(2);
    expect((writeThis * 100) / 5).toBeLessThan(5);
  });

  it('prices the Content Editor’s runs, as the Next step window says before one starts (the user, 2026-11-03)', () => {
    const { editorBrief, editorFix, editorRewrite, editorWrite } = aiEstimateCosts();
    for (const usd of [editorBrief, editorFix, editorRewrite, editorWrite]) {
      expect(usd).toBeGreaterThan(0);
    }
    // A brief reads, on the cheaper model; a page written whole takes the most.
    expect(editorBrief).toBeLessThan(editorFix);
    expect(editorRewrite).toBeLessThan(editorWrite);
  });

  it('prices a keyword import round on the plan: its cap per import, in calls (#3645)', () => {
    vi.stubEnv('PROMPT_SUGGESTION_MODEL', 'google/gemini-3-flash-preview');
    const call = generationCostUsd('google/gemini-3-flash-preview', {
      inputTokens: 5_000,
      outputTokens: 3_000,
    });
    // Growth: 100 prompts, 20 groups of 5 in 4 calls; 33 groups of 3 in 7.
    const growth = aiEstimateCosts({ plan: { limits: { maxPrompts: 250 } } });
    expect(growth.keywordImport5).toBeCloseTo(4 * call, 6);
    expect(growth.keywordImport3).toBeCloseTo(7 * call, 6);
    // A trial without a card: 50 prompts, two calls.
    const noCard = aiEstimateCosts({ plan: { noCardTrial: true, trial: true, limits: {} } });
    expect(noCard.keywordImport5).toBeCloseTo(2 * call, 6);
    // Well under a percent of Growth's budget, as the window rounds to "under 1%".
    expect((growth.keywordImport5 * 100) / 25).toBeLessThan(1);
    // Without a plan, no keyword import estimate.
    expect(aiEstimateCosts()).not.toHaveProperty('keywordImport5');
  });

  it('follows the write model a server runs on', () => {
    vi.stubEnv('CONTENT_READ_MODEL', 'anthropic/claude-haiku-5-5');
    vi.stubEnv('CONTENT_WRITE_MODEL', 'anthropic/claude-haiku-5-5');
    const cheaper = aiEstimateCosts().writeThis;
    vi.stubEnv('CONTENT_WRITE_MODEL', 'anthropic/claude-sonnet-5-5');
    expect(aiEstimateCosts().writeThis).toBeGreaterThan(cheaper);
  });
});

describe('the AI checks of a draft’s Site Audit estimate', () => {
  it('prices its views’ calls on the audit’s model', async () => {
    vi.stubEnv('AUDIT_LLM_MODEL', 'google/gemini-3-flash-preview');
    const { auditAiChecks } = aiEstimateCosts();
    expect(auditAiChecks).toBeCloseTo(
      generationCostUsd('google/gemini-3-flash-preview', {
        inputTokens: 5_000,
        outputTokens: 1_500,
      }),
      6,
    );
    // Under 1% of Starter's $5.
    expect((auditAiChecks * 100) / 5).toBeLessThan(1);
  });
});
