// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';

/** Data health (00568): the action hands the window and filters to the RPC and maps its rows. */

const BRAND = '11111111-1111-4111-8111-111111111111';
const TOPIC = '22222222-2222-4222-8222-222222222222';

const db = vi.hoisted(() => ({
  rpc: vi.fn<(name: string, args: Record<string, unknown>) => Promise<unknown>>(),
}));
vi.mock('@/lib/supabase/scoped', () => ({ dbClient: async () => ({ rpc: db.rpc }) }));

import { getDataHealth, getRepeatGaps } from './data-health';

beforeEach(() => {
  db.rpc.mockReset();
  db.rpc.mockResolvedValue({
    data: [{ platform: 'chatgpt-web', expected: 100, received: 98, last_answer_at: null }],
    error: null,
  });
});

describe('getDataHealth', () => {
  it('passes the days, region and topic to brand_data_health', async () => {
    const health = await getDataHealth(BRAND, {
      dayFrom: '2026-11-22',
      dayTo: '2026-11-28',
      region: 'US',
      topicId: TOPIC,
    });
    expect(db.rpc).toHaveBeenCalledWith('brand_data_health', {
      p_brand_id: BRAND,
      p_day_from: '2026-11-22',
      p_day_to: '2026-11-28',
      p_region: 'US',
      p_topic_id: TOPIC,
      p_platform_models: expect.any(Object),
      p_known_cities: expect.any(Array),
    });
    expect(health.rows[0]).toMatchObject({ platform: 'chatgpt-web', missing: 2, percent: 98 });
    expect(health.percent).toBe(98);
  });

  it("passes a finished run's last day and end, for the 24-hour view", async () => {
    await getDataHealth(BRAND, {
      dayFrom: '2026-11-30',
      dayTo: '2026-11-30',
      completeTo: '2026-11-30',
      askedBefore: '2026-11-30T03:19:38.604+00:00',
    });
    expect(db.rpc).toHaveBeenCalledWith(
      'brand_data_health',
      expect.objectContaining({
        p_day_from: '2026-11-30',
        p_day_to: '2026-11-30',
        p_complete_to: '2026-11-30',
        p_asked_before: '2026-11-30T03:19:38.604+00:00',
      }),
    );
  });

  it("passes a funnel stage as its intents, and refuses one it doesn't know", async () => {
    await getDataHealth(BRAND, { stage: 'compare' });
    expect(db.rpc).toHaveBeenCalledWith(
      'brand_data_health',
      expect.objectContaining({ p_intents: ['comparison', 'vs-review'] }),
    );
    await expect(getDataHealth(BRAND, { stage: 'buy' as never })).rejects.toThrow('invalid');
  });

  it('refuses a run end that is not a time', async () => {
    await expect(getDataHealth(BRAND, { askedBefore: 'yesterday' })).rejects.toThrow('invalid');
  });

  it('leaves open bounds and absent filters out', async () => {
    await getDataHealth(BRAND);
    expect(db.rpc).toHaveBeenCalledWith('brand_data_health', {
      p_brand_id: BRAND,
      p_day_from: undefined,
      p_day_to: undefined,
      p_region: undefined,
      p_topic_id: undefined,
      p_platform_models: expect.any(Object),
      p_known_cities: expect.any(Array),
    });
  });

  it('hands over what the run skips by: the engine → country list map and the known cities', async () => {
    await getDataHealth(BRAND);
    const sent = db.rpc.mock.calls[0][1] as {
      p_platform_models: Record<string, string>;
      p_known_cities: string[];
    };
    // The same map the API's CLORO_COUNTRY_MODELS keys the country lists by.
    expect(sent.p_platform_models).toMatchObject({
      'chatgpt-web': 'chatgpt',
      'gemini-web': 'gemini',
      'google-aimode': 'aimode',
      'google-aio': 'aioverview',
      'copilot-web': 'bing_aimode',
    });
    // City codes as prompts store them; an unknown one is not among them.
    expect(sent.p_known_cities).toContain('TR~ISTANBUL');
    expect(sent.p_known_cities).toContain('US~NEW_YORK');
    expect(sent.p_known_cities).not.toContain('TR~NOWHERE');
    expect(sent.p_known_cities.every((c) => c === c.toUpperCase())).toBe(true);
  });

  it('refuses a bad brand id or day without reading', async () => {
    await expect(getDataHealth('nope')).rejects.toThrow('invalid');
    await expect(getDataHealth(BRAND, { dayFrom: '28/11/2026' })).rejects.toThrow('invalid');
    expect(db.rpc).not.toHaveBeenCalled();
  });

  it('throws when the read fails', async () => {
    db.rpc.mockResolvedValue({ data: null, error: { message: 'timeout' } });
    await expect(getDataHealth(BRAND)).rejects.toThrow('timeout');
  });
});

describe('getRepeatGaps', () => {
  it('reads the last 7 days under the region, topic and stage, never the date range', async () => {
    db.rpc.mockResolvedValue({
      data: [
        {
          prompt_id: 'p1',
          prompt_text: 'best x',
          platform: 'gemini-web',
          empty_days: 3,
          reason: 'failed',
          no_overview_days: 0,
          last_day: '2026-12-23',
        },
      ],
      error: null,
    });
    const result = await getRepeatGaps(BRAND, { region: 'US', topicId: TOPIC, stage: 'compare' });
    expect(db.rpc).toHaveBeenCalledWith('brand_repeat_gaps', {
      p_brand_id: BRAND,
      p_region: 'US',
      p_topic_id: TOPIC,
      p_platform_models: expect.any(Object),
      p_known_cities: expect.any(Array),
      p_intents: ['comparison', 'vs-review'],
      p_days: 7,
      p_min_days: 2,
    });
    expect(result.gaps[0]).toMatchObject({
      platform: 'gemini-web',
      emptyDays: 3,
      reason: 'failed',
    });
  });

  it('refuses a brand id that is not one', async () => {
    await expect(getRepeatGaps('nope')).rejects.toThrow('invalid');
  });
});
