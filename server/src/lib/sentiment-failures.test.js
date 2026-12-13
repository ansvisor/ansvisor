import { beforeEach, describe, expect, it, vi } from 'vitest';

const logger = vi.hoisted(() => ({ info: vi.fn(), warn: vi.fn(), error: vi.fn() }));
vi.mock('./logger.js', () => ({ logger, default: logger }));

const {
  TALLY_HOURS,
  noteSentimentResult,
  reportSentimentFailures,
  resetSentimentFailures,
  sentimentTally,
} = await import('./sentiment-failures.js');

const HOUR = 3_600_000;
const NOW = Date.parse('2026-12-12T06:30:00Z');
const ok = { sentiment: 'positive', confidence: 0.9, reason: '' };
const STEP = {
  step: 'chat',
  provider: 'openai',
  model: 'gpt-5-mini',
  status: 401,
  message: 'Incorrect API key provided',
};
const failedWith = (error, steps = [STEP]) => ({
  sentiment: 'neutral',
  confidence: 0,
  reason: 'Analysis failed',
  failed: true,
  error,
  steps,
});
const failed = failedWith('chat model (openai/gpt-5-mini): 401 Incorrect API key provided');

beforeEach(() => {
  resetSentimentFailures();
  logger.error.mockClear();
});

describe('reportSentimentFailures', () => {
  it('logs one error naming the brand, the run, how many of its answers failed and why', () => {
    noteSentimentResult('b1', failedWith('first reason'), NOW);
    noteSentimentResult('b1', ok, NOW);
    noteSentimentResult('b1', failed, NOW);
    noteSentimentResult('b2', failedWith('another brand'), NOW);

    expect(reportSentimentFailures('b1', { runId: 'run-1' })).toEqual({
      failed: 2,
      lastError: failed.error,
    });

    expect(logger.error).toHaveBeenCalledTimes(1);
    const [fields, message] = logger.error.mock.calls[0];
    expect(fields).toEqual({ brandId: 'b1', runId: 'run-1', failed: 2, lastError: failed.error });
    expect(message).toContain('2 answer(s) naming the brand saved as neutral');
    expect(message).toContain('DECIDER_PROVIDER, SENTIMENT_MODEL');
  });

  it('starts the count again, and says nothing for a brand without failures', () => {
    noteSentimentResult('b1', failed, NOW);
    reportSentimentFailures('b1');
    logger.error.mockClear();

    expect(reportSentimentFailures('b1')).toEqual({ failed: 0, lastError: null });
    noteSentimentResult('b3', ok, NOW);
    expect(reportSentimentFailures('b3')).toEqual({ failed: 0, lastError: null });
    expect(logger.error).not.toHaveBeenCalled();
  });

  it('keeps the last reason given when a later failure gives none', () => {
    noteSentimentResult('b1', failed, NOW);
    noteSentimentResult('b1', { ...failed, error: undefined }, NOW);

    expect(reportSentimentFailures('b1')).toEqual({ failed: 2, lastError: failed.error });
  });
});

describe('sentimentTally', () => {
  it("counts this server's analyses and failures over the last day, with the last failure", () => {
    noteSentimentResult('b1', ok, NOW - (TALLY_HOURS + 1) * HOUR);
    noteSentimentResult('b1', failedWith('older reason', []), NOW - 2 * HOUR);
    noteSentimentResult('b2', ok, NOW - HOUR);
    noteSentimentResult('b2', failed, NOW);

    expect(sentimentTally(NOW)).toEqual({
      analysed: 3,
      failed: 2,
      hours: TALLY_HOURS,
      lastError: failed.error,
      lastErrorAt: new Date(NOW).toISOString(),
      lastSteps: [STEP],
    });
    // A day on, only the last hour's are left.
    expect(sentimentTally(NOW + (TALLY_HOURS - 1) * HOUR)).toMatchObject({
      analysed: 1,
      failed: 1,
      hours: TALLY_HOURS,
    });
  });

  it('gives no reason once the failures are past the day', () => {
    noteSentimentResult('b1', failed, NOW);
    noteSentimentResult('b1', ok, NOW + TALLY_HOURS * HOUR);

    expect(sentimentTally(NOW + TALLY_HOURS * HOUR)).toEqual({
      analysed: 1,
      failed: 0,
      hours: TALLY_HOURS,
      lastError: null,
      lastErrorAt: null,
      lastSteps: [],
    });
  });

  it('is empty on a server that analysed nothing', () => {
    expect(sentimentTally(NOW)).toEqual({
      analysed: 0,
      failed: 0,
      hours: TALLY_HOURS,
      lastError: null,
      lastErrorAt: null,
      lastSteps: [],
    });
  });
});
