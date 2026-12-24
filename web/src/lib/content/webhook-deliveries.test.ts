import { describe, expect, it } from 'vitest';
import {
  deliveriesSince,
  deliverySucceeded,
  prettyPayload,
  toDeliveryDetail,
  toDeliverySummary,
} from './webhook-deliveries';

const ROW = {
  id: 'd2',
  event: 'daily_pulse.created',
  status_code: 200,
  error: null,
  duration_ms: 312,
  created_at: '2026-12-23T03:12:08Z',
  redelivery_of: 'd1',
  url_host: 'hooks.example.com',
  payload: '{"event":"daily_pulse.created"}',
  response_excerpt: 'ok',
};

describe('webhook deliveries (#3468)', () => {
  it('reads a row, and a resend carries the first send’s delivery id', () => {
    expect(toDeliverySummary(ROW)).toEqual({
      id: 'd2',
      event: 'daily_pulse.created',
      statusCode: 200,
      error: null,
      durationMs: 312,
      createdAt: '2026-12-23T03:12:08Z',
      isRedelivery: true,
    });
    expect(toDeliveryDetail(ROW).deliveryKey).toBe('d1');
    expect(toDeliveryDetail({ ...ROW, redelivery_of: null }).deliveryKey).toBe('d2');
  });

  it('counts only a 2xx as delivered', () => {
    expect(deliverySucceeded({ statusCode: 204 })).toBe(true);
    expect(deliverySucceeded({ statusCode: 302 })).toBe(false);
    expect(deliverySucceeded({ statusCode: 500 })).toBe(false);
    expect(deliverySucceeded({ statusCode: null })).toBe(false);
  });

  it('indents a JSON body, and leaves anything else as sent', () => {
    expect(prettyPayload('{"a":1}')).toBe('{\n  "a": 1\n}');
    expect(prettyPayload('not json')).toBe('not json');
  });

  it('lists the last 30 days', () => {
    expect(deliveriesSince(new Date('2026-12-31T00:00:00Z'))).toBe('2026-12-01T00:00:00.000Z');
  });
});
