import { beforeEach, describe, expect, it, vi } from 'vitest';

const brandRow = { data: { id: 'b1', name: 'Acme' }, error: null };
let brandAnswer = brandRow;
const chain = {
  select: () => chain,
  eq: () => chain,
  maybeSingle: () => Promise.resolve(brandAnswer),
};
vi.mock('../config/supabase.js', () => ({ default: { from: () => chain } }));
const dispatchBrandWebhook = vi.fn(async () => ({ sent: 1, failed: 0 }));
vi.mock('./webhook-dispatch.js', () => ({
  dispatchBrandWebhook: (...a) => dispatchBrandWebhook(...a),
}));
vi.mock('./logger.js', () => ({ logger: { warn: vi.fn() } }));

const { sendTrackingRunWebhook, trackingRunPayload, TRACKING_RUN_COMPLETED } =
  await import('./tracking-run-webhook.js');

const run = {
  brandId: 'b1',
  runId: 'run-1',
  source: 'cron',
  startedAt: '2026-12-17T00:00:04.000Z',
  completedAt: '2026-12-17T01:12:30.000Z',
  resultCount: 412,
};

beforeEach(() => {
  brandAnswer = brandRow;
  dispatchBrandWebhook.mockClear();
});

describe('trackingRunPayload', () => {
  it('names the brand, the run and the day to read its answers by', () => {
    expect(
      trackingRunPayload(
        { id: 'b1', name: 'Acme' },
        {
          id: 'run-1',
          source: 'cron',
          startedAt: run.startedAt,
          completedAt: run.completedAt,
          resultCount: 412,
        },
      ),
    ).toEqual({
      event: 'tracking_run.completed',
      brand: { id: 'b1', name: 'Acme' },
      run: {
        id: 'run-1',
        source: 'cron',
        date: '2026-12-17',
        started_at: run.startedAt,
        completed_at: run.completedAt,
        result_count: 412,
      },
    });
  });
});

describe('sendTrackingRunWebhook', () => {
  it('sends the event to the brand’s subscribed webhooks', async () => {
    await expect(sendTrackingRunWebhook(run)).resolves.toEqual({ sent: 1, failed: 0 });
    const [brandId, payload] = dispatchBrandWebhook.mock.calls[0];
    expect(brandId).toBe('b1');
    expect(payload.event).toBe(TRACKING_RUN_COMPLETED);
    expect(payload.run.result_count).toBe(412);
  });

  it('sends nothing when the brand is gone', async () => {
    brandAnswer = { data: null, error: null };
    await expect(sendTrackingRunWebhook(run)).resolves.toEqual({ sent: 0, failed: 0 });
    expect(dispatchBrandWebhook).not.toHaveBeenCalled();
  });

  it('never throws, so the stamp stands', async () => {
    dispatchBrandWebhook.mockRejectedValueOnce(new Error('boom'));
    await expect(sendTrackingRunWebhook(run)).resolves.toEqual({ sent: 0, failed: 0 });
  });
});
