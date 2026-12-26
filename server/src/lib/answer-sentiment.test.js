import { describe, it, expect, vi, beforeEach } from 'vitest';

const analyzeSentimentAI = vi.fn();
const analyzeAnswerSentimentAI = vi.fn();
const noteSentimentResult = vi.fn();

vi.mock('./ai-tracker.js', () => ({
  analyzeSentimentAI: (...args) => analyzeSentimentAI(...args),
  analyzeAnswerSentimentAI: (...args) => analyzeAnswerSentimentAI(...args),
}));
vi.mock('./sentiment-failures.js', () => ({
  noteSentimentResult: (...args) => noteSentimentResult(...args),
}));

const { answerSentiment, rivalsToRead } = await import('./answer-sentiment.js');

const BRAND = { brandName: 'Acme', domains: ['acme.com'], aliases: [] };
const RIVALS = [
  { id: 'c1', name: 'Globex', domain: 'globex.com' },
  { id: 'c2', name: 'Initech', domain: '' },
];

beforeEach(() => {
  analyzeSentimentAI.mockReset();
  analyzeAnswerSentimentAI.mockReset();
  noteSentimentResult.mockReset();
});

describe('rivalsToRead', () => {
  it('reads the competitors the answer names', () => {
    expect(rivalsToRead('Globex leads.', BRAND, RIVALS, 0, {}).map((c) => c.id)).toEqual(['c1']);
  });

  it('reads none when the brand’s sentiment is off', () => {
    expect(
      rivalsToRead('Globex leads.', { ...BRAND, sentimentEnabled: false }, RIVALS, 1, {}),
    ).toEqual([]);
  });

  it('with RIVAL_SENTIMENT_ONLY_WITH_BRAND, only beside the brand', () => {
    const env = { RIVAL_SENTIMENT_ONLY_WITH_BRAND: 'true' };
    expect(rivalsToRead('Globex leads.', BRAND, RIVALS, 0, env)).toEqual([]);
    expect(rivalsToRead('Acme and Globex.', BRAND, RIVALS, 1, env).map((c) => c.id)).toEqual([
      'c1',
    ]);
  });
});

describe('answerSentiment', () => {
  it('asks no model when nothing tracked is named', async () => {
    const out = await answerSentiment({
      text: 'Nothing here.',
      brandId: 'b1',
      brandInfo: BRAND,
      competitors: RIVALS,
      mentionCount: 0,
    });
    expect(out.sentimentResult).toMatchObject({
      sentiment: 'neutral',
      reason: 'Brand not mentioned',
    });
    expect(out.rivalSentiments).toBeNull();
    expect(analyzeSentimentAI).not.toHaveBeenCalled();
    expect(analyzeAnswerSentimentAI).not.toHaveBeenCalled();
  });

  it('reads the brand alone as before when no competitor is named', async () => {
    analyzeSentimentAI.mockResolvedValue({ sentiment: 'positive', confidence: 1, reason: '' });
    const out = await answerSentiment({
      text: 'Acme is great.',
      brandId: 'b1',
      brandInfo: BRAND,
      competitors: RIVALS,
      mentionCount: 1,
    });
    expect(analyzeSentimentAI).toHaveBeenCalledTimes(1);
    expect(analyzeAnswerSentimentAI).not.toHaveBeenCalled();
    expect(out.sentimentResult.sentiment).toBe('positive');
    expect(noteSentimentResult).toHaveBeenCalledWith('b1', out.sentimentResult);
  });

  it('reads the brand and the named competitors in one call', async () => {
    const rivals = new Map([['c1', { sentiment: 'negative', reason: 'x' }]]);
    analyzeAnswerSentimentAI.mockResolvedValue({
      brand: { sentiment: 'positive', confidence: 1, reason: '' },
      rivals,
    });
    const out = await answerSentiment({
      text: 'Acme beats Globex.',
      brandId: 'b1',
      brandInfo: BRAND,
      competitors: RIVALS,
      mentionCount: 1,
    });
    expect(analyzeAnswerSentimentAI).toHaveBeenCalledTimes(1);
    expect(analyzeAnswerSentimentAI.mock.calls[0][2]).toMatchObject({ analyseBrand: true });
    expect(analyzeAnswerSentimentAI.mock.calls[0][2].rivals.map((c) => c.id)).toEqual(['c1']);
    expect(analyzeSentimentAI).not.toHaveBeenCalled();
    expect(out.sentimentResult.sentiment).toBe('positive');
    expect(out.rivalSentiments).toBe(rivals);
    expect(noteSentimentResult).toHaveBeenCalledWith('b1', out.sentimentResult);
  });

  it('reads competitors alone when the brand isn’t named, keeping the brand neutral', async () => {
    analyzeAnswerSentimentAI.mockResolvedValue({ brand: null, rivals: new Map() });
    const out = await answerSentiment({
      text: 'Globex and Initech.',
      brandId: 'b1',
      brandInfo: BRAND,
      competitors: RIVALS,
      mentionCount: 0,
    });
    expect(analyzeAnswerSentimentAI.mock.calls[0][2].analyseBrand).toBe(false);
    expect(out.sentimentResult).toMatchObject({
      sentiment: 'neutral',
      reason: 'Brand not mentioned',
    });
    // Counted on the server's tally only, never as the brand's neutral answers.
    expect(noteSentimentResult).toHaveBeenCalledWith(null, expect.anything());
  });
});
