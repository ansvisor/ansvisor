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
const failed = { sentiment: 'neutral', confidence: 0, reason: 'Analysis failed', failed: true };

beforeEach(() => {
  resetSentimentFailures();
  logger.error.mockClear();
});

describe('reportSentimentFailures', () => {
  it('logs one error naming the brand, the run and how many of its answers failed', () => {
    noteSentimentResult('b1', failed, NOW);
    noteSentimentResult('b1', ok, NOW);
    noteSentimentResult('b1', failed, NOW);
    noteSentimentResult('b2', failed, NOW);

    expect(reportSentimentFailures('b1', { runId: 'run-1' })).toBe(2);

    expect(logger.error).toHaveBeenCalledTimes(1);
    const [fields, message] = logger.error.mock.calls[0];
    expect(fields).toEqual({ brandId: 'b1', runId: 'run-1', failed: 2 });
    expect(message).toContain('2 answer(s) naming the brand saved as neutral');
    expect(message).toContain('DECIDER_PROVIDER, SENTIMENT_MODEL');
  });

  it('starts the count again, and says nothing for a brand without failures', () => {
    noteSentimentResult('b1', failed, NOW);
    reportSentimentFailures('b1');
    logger.error.mockClear();

    expect(reportSentimentFailures('b1')).toBe(0);
    noteSentimentResult('b3', ok, NOW);
    expect(reportSentimentFailures('b3')).toBe(0);
    expect(logger.error).not.toHaveBeenCalled();
  });
});

describe('sentimentTally', () => {
  it("counts this server's analyses and failures over the last day", () => {
    noteSentimentResult('b1', ok, NOW - (TALLY_HOURS + 1) * HOUR);
    noteSentimentResult('b1', failed, NOW - 2 * HOUR);
    noteSentimentResult('b2', ok, NOW - HOUR);
    noteSentimentResult('b2', failed, NOW);

    expect(sentimentTally(NOW)).toEqual({ analysed: 3, failed: 2, hours: TALLY_HOURS });
    // A day on, only the last hour's are left.
    expect(sentimentTally(NOW + (TALLY_HOURS - 1) * HOUR)).toEqual({
      analysed: 1,
      failed: 1,
      hours: TALLY_HOURS,
    });
  });

  it('is empty on a server that analysed nothing', () => {
    expect(sentimentTally(NOW)).toEqual({ analysed: 0, failed: 0, hours: TALLY_HOURS });
  });
});
