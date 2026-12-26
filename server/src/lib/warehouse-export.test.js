import { describe, expect, it } from 'vitest';
import {
  ANSWER_CSV_HEADERS,
  CATCH_UP_DAYS,
  PROBE_WORKSPACE_ID,
  answerRecord,
  bucketUrl,
  checkConnection,
  dayAction,
  dayIsReady,
  daysBefore,
  errorCodeOf,
  externalIdOf,
  formatLines,
  headerText,
  isConnectionError,
  objectKey,
  ownershipProbeKey,
  summaryCounter,
  sweepDays,
  testKey,
  writeConnection,
} from './warehouse-export.js';

const S3 = {
  provider: 's3',
  bucket: 'acme-analytics',
  prefix: '/ansvisor/',
  region: 'eu-west-1',
  roleArn: 'arn:aws:iam::555000111222:role/ansvisor-export',
};

describe('checkConnection', () => {
  it('cleans an S3 connection', () => {
    expect(checkConnection(S3)).toEqual({ ok: true, value: { ...S3, prefix: 'ansvisor' } });
  });

  it('keeps only what GCS needs', () => {
    expect(checkConnection({ ...S3, provider: 'gcs' })).toEqual({
      ok: true,
      value: { provider: 'gcs', bucket: 'acme-analytics', prefix: 'ansvisor' },
    });
  });

  it.each([
    [{ ...S3, provider: 'azure' }, 'provider'],
    [{ ...S3, bucket: 'Acme' }, 'bucket'],
    [{ ...S3, bucket: 'a..b' }, 'bucket'],
    [{ ...S3, prefix: 'a/../b' }, 'prefix'],
    [{ ...S3, prefix: 'a b' }, 'prefix'],
    [{ ...S3, region: 'europe' }, 'region'],
    [{ ...S3, roleArn: 'arn:aws:iam::1:role/x' }, 'role_arn'],
  ])('refuses %o (%s)', (raw, error) => {
    expect(checkConnection(raw)).toEqual({ ok: false, error });
  });

  it('never takes an External ID from the caller', () => {
    expect(checkConnection({ ...S3, externalId: 'mine' }).value.externalId).toBeUndefined();
    expect(externalIdOf('org-1')).toBe('ansvisor-org-1');
  });
});

describe('keys', () => {
  const brand = { id: 'b1', slug: 'Acme Outdoor' };
  it('puts a day under kind, date and brand', () => {
    expect(
      objectKey({
        prefix: 'ansvisor',
        kind: 'answers',
        day: '2026-12-17',
        brand,
        format: 'ndjson',
      }),
    ).toBe('ansvisor/answers/date=2026-12-17/brand=acme-outdoor.ndjson.gz');
    expect(
      objectKey({ prefix: '', kind: 'summary', day: '2026-12-17', brand, format: 'csv' }),
    ).toBe('summary/date=2026-12-17/brand=acme-outdoor.csv.gz');
  });

  it('names each test file anew', () => {
    expect(testKey('ansvisor', new Date('2026-12-17T06:12:00.000Z'))).toBe(
      'ansvisor/_ansvisor_test/2026-12-17T06-12-00-000Z.json',
    );
    expect(bucketUrl({ provider: 'gcs', bucket: 'acme', prefix: 'x' })).toBe('gs://acme/x/');
  });
});

const ROW = {
  id: 'r1',
  created_at: '2026-12-17T03:04:05.123+00:00',
  prompt_id: 'p1',
  platform: 'chatgpt',
  model_used: 'gpt-5',
  region: 'US',
  response: 'Acme, then Rival.',
  citations: [{ url: 'https://a.com', title: 'A' }, { url: 'https://b.com' }, { bad: 1 }],
  mention_count: 2,
  mention_position: 1,
  mentioned_entity_count: 2,
  citation_count: 1,
  citation_position: 2,
  competitor_mentions: [
    { competitor_id: 'c1', name: 'Rival', mention_count: 1, mention_position: 2 },
  ],
  visibility_score: '72.5',
  sentiment: 'positive',
  search_queries: [
    { query: ' best  tents 2026 ', source_platform: 'chatgpt' },
    { query: 'Best tents 2026' },
    { query: 'acme tent review', engine: 'web', source_platform: 'perplexity-web' },
    { bad: 1 },
  ],
  follow_up_questions: ['Which tent is lightest?', 'which tent is lightest?', '', 7],
};
const BRAND = { id: 'b1', name: 'Acme' };
const PROMPT = { text: 'best tents', topic: 'Camping' };

describe('answerRecord', () => {
  it('gives the answers API’s shape with the day and brand', () => {
    const r = answerRecord(ROW, BRAND, PROMPT, 1);
    expect(r).toMatchObject({
      day: '2026-12-17',
      brand_id: 'b1',
      brand: 'Acme',
      prompt: 'best tents',
      topic: 'Camping',
      model: 'gpt-5',
      run: 1,
      mentioned: true,
      position: 1,
      brands_named: 2,
      citation_position: 2,
      visibility_score: 72.5,
      sentiment: 'positive',
      competitors: [
        { competitor_id: 'c1', name: 'Rival', mention_count: 1, citation_count: 0, position: 2 },
      ],
      citations: [
        { position: 1, url: 'https://a.com', title: 'A' },
        { position: 2, url: 'https://b.com', title: null },
      ],
      response: 'Acme, then Rival.',
      fan_outs: [
        { query: 'best tents 2026', engine: null, source_platform: 'chatgpt' },
        { query: 'acme tent review', engine: 'web', source_platform: 'perplexity-web' },
      ],
      follow_up_questions: ['Which tent is lightest?'],
    });
  });

  it('gives empty lists when the answer has no fan-outs or follow-ups', () => {
    const r = answerRecord(
      { ...ROW, search_queries: null, follow_up_questions: null },
      BRAND,
      PROMPT,
      1,
    );
    expect(r.fan_outs).toEqual([]);
    expect(r.follow_up_questions).toEqual([]);
  });

  it('leaves sentiment out when the brand’s analysis is off', () => {
    expect(answerRecord(ROW, BRAND, PROMPT, 1, false).sentiment).toBeNull();
  });
});

describe('formatLines', () => {
  const r = answerRecord(ROW, BRAND, PROMPT, 1);
  it('writes one JSON object a line', () => {
    expect(JSON.parse(formatLines('answers', [r], 'ndjson'))).toEqual(r);
    expect(headerText('answers', 'ndjson')).toBe('');
  });

  it('joins lists with "|" in CSV', () => {
    const header = headerText('answers', 'csv');
    expect(header.trim().split(',')).toEqual(ANSWER_CSV_HEADERS);
    const line = formatLines('answers', [r], 'csv');
    expect(line).toContain('https://a.com|https://b.com');
    expect(line).toContain(',Rival,2,');
    // Then competitor_sentiments, empty for a rival the analysis didn't read.
    expect(line.trim().endsWith(',best tents 2026|acme tent review,Which tent is lightest?,')).toBe(
      true,
    );
  });
});

describe('summaryCounter', () => {
  it('sums per platform and for all', () => {
    const s = summaryCounter(BRAND, '2026-12-17');
    s.add(answerRecord(ROW, BRAND, PROMPT, 1));
    s.add(
      answerRecord(
        {
          ...ROW,
          id: 'r2',
          mention_count: 0,
          mention_position: null,
          citation_count: 0,
          citation_position: null,
          sentiment: 'neutral',
        },
        BRAND,
        PROMPT,
        2,
      ),
    );
    s.add(answerRecord({ ...ROW, id: 'r3', platform: 'gemini' }, BRAND, PROMPT, 1));
    const rows = s.rows();
    expect(rows.map((r) => r.platform)).toEqual(['chatgpt', 'gemini', 'all']);
    expect(rows[0]).toMatchObject({
      answers: 2,
      prompts: 1,
      mention_rate: 50,
      citation_rate: 50,
      share_of_voice: 50,
      avg_position: 1,
      positive: 1,
      neutral: 1,
      negative: 0,
    });
    expect(rows[2].answers).toBe(3);
    // Citation position (#3646): over the answers that cite the brand only.
    expect(rows[0].avg_citation_position).toBe(2);
    s.add(answerRecord({ ...ROW, id: 'r4', citation_position: 5 }, BRAND, PROMPT, 3));
    expect(s.rows()[0].avg_citation_position).toBe(3.5);
  });
});

const run = (started, completed = started) => ({ started_at: started, completed_at: completed });

describe('dayIsReady', () => {
  const day = '2026-12-17';
  it('waits for the day’s run to finish (a brand without a zone: 02:00 UTC)', () => {
    const now = new Date('2026-12-17T06:00:00Z');
    expect(dayIsReady({ day, now, zone: null, maxRuns: 1, runs: [] })).toBe(false);
    expect(
      dayIsReady({ day, now, zone: null, maxRuns: 1, runs: [run('2026-12-17T02:00:10Z', null)] }),
    ).toBe(false);
    expect(
      dayIsReady({ day, now, zone: null, maxRuns: 1, runs: [run('2026-12-17T02:00:10Z')] }),
    ).toBe(true);
  });

  it('doesn’t count a Track now before the day’s run', () => {
    const now = new Date('2026-12-17T01:30:00Z');
    expect(
      dayIsReady({ day, now, zone: null, maxRuns: 1, runs: [run('2026-12-17T01:00:00Z')] }),
    ).toBe(false);
  });

  it('waits past the last run hour for extra runs a day', () => {
    const runs = [run('2026-12-17T02:00:10Z')];
    // 4 runs: 02:00, 08:00, 14:00, 20:00 UTC; the last one's answers by 22:00.
    expect(
      dayIsReady({ day, now: new Date('2026-12-17T21:00:00Z'), zone: null, maxRuns: 4, runs }),
    ).toBe(false);
    expect(
      dayIsReady({ day, now: new Date('2026-12-17T22:00:00Z'), zone: null, maxRuns: 4, runs }),
    ).toBe(true);
  });

  it('writes a day no run finished once it is well over', () => {
    expect(
      dayIsReady({ day, now: new Date('2026-12-18T02:59:00Z'), zone: null, maxRuns: 1, runs: [] }),
    ).toBe(false);
    expect(
      dayIsReady({ day, now: new Date('2026-12-18T03:00:00Z'), zone: null, maxRuns: 1, runs: [] }),
    ).toBe(true);
  });
});

describe('dayAction', () => {
  const now = new Date('2026-12-17T12:00:00Z');
  const base = { today: '2026-12-17', startDay: '2026-11-17', connectDay: '2026-12-10', now };

  it('writes a new day once ready, within the catch-up days', () => {
    expect(dayAction({ ...base, day: '2026-12-17', ready: true })).toBe('write');
    expect(dayAction({ ...base, day: '2026-12-17', ready: false })).toBeNull();
  });

  it('writes the history before the connect day, but not a paused gap after it', () => {
    expect(dayAction({ ...base, day: '2026-11-20', ready: true })).toBe('write');
    const old = daysBefore('2026-12-17', CATCH_UP_DAYS + 1);
    expect(dayAction({ ...base, connectDay: '2026-12-01', day: old, ready: true })).toBeNull();
  });

  it('retries a failed day for 7 days only', () => {
    const row = { status: 'failed' };
    expect(
      dayAction({ ...base, day: daysBefore('2026-12-17', CATCH_UP_DAYS), row, ready: true }),
    ).toBe('write');
    expect(
      dayAction({ ...base, day: daysBefore('2026-12-17', CATCH_UP_DAYS + 1), row, ready: true }),
    ).toBeNull();
  });

  it('writes a queued day whatever its date, and leaves written ones', () => {
    expect(dayAction({ ...base, day: '2026-10-01', row: { status: 'queued' }, ready: false })).toBe(
      'write',
    );
    expect(
      dayAction({ ...base, day: '2026-12-16', row: { status: 'written' }, ready: true }),
    ).toBeNull();
    expect(
      dayAction({ ...base, day: '2026-12-16', row: { status: 'empty' }, ready: true }),
    ).toBeNull();
  });

  it('takes a day back from a server that went quiet', () => {
    const fresh = { status: 'writing', claimed_at: '2026-12-17T11:50:00Z' };
    const stale = { status: 'writing', claimed_at: '2026-12-17T11:00:00Z' };
    expect(dayAction({ ...base, day: '2026-12-16', row: fresh, ready: true })).toBeNull();
    expect(dayAction({ ...base, day: '2026-12-16', row: stale, ready: true })).toBe('write');
  });
});

describe('sweepDays', () => {
  it('goes from today back to the first day sent, 30 days at most', () => {
    expect(sweepDays('2026-12-15', '2026-12-17')).toEqual([
      '2026-12-17',
      '2026-12-16',
      '2026-12-15',
    ]);
    expect(sweepDays('2026-01-01', '2026-12-17')).toHaveLength(31);
  });
});

describe('errors', () => {
  it('keeps known codes and tells the connection’s from the day’s', () => {
    expect(errorCodeOf({ code: 'role_denied' })).toBe('role_denied');
    expect(errorCodeOf(new Error('x'))).toBe('write_failed');
    expect(isConnectionError('write_denied')).toBe(true);
    expect(isConnectionError('already_exists')).toBe(false);
    expect(isConnectionError('read_failed')).toBe(false);
  });
});

describe('writeConnection', () => {
  const ORG = '22222222-2222-2222-2222-222222222222';

  it('keeps S3 as typed, with the workspace’s External ID', () => {
    expect(
      writeConnection(
        { provider: 's3', bucket: 'b', prefix: '/x/', region: 'eu-west-1', roleArn: 'r' },
        ORG,
      ),
    ).toEqual({
      provider: 's3',
      bucket: 'b',
      prefix: 'x',
      region: 'eu-west-1',
      roleArn: 'r',
      externalId: `ansvisor-${ORG}`,
    });
  });

  it('puts GCS files in the workspace’s own folder', () => {
    expect(writeConnection({ provider: 'gcs', bucket: 'b', prefix: 'x' }, ORG)).toEqual({
      provider: 'gcs',
      bucket: 'b',
      prefix: `x/ansvisor-${ORG}`,
      basePrefix: 'x',
    });
  });

  it('tries the ownership check in another workspace’s folder', () => {
    expect(ownershipProbeKey('x')).toBe(
      `x/ansvisor-${PROBE_WORKSPACE_ID}/_ansvisor_ownership_check.json`,
    );
    expect(ownershipProbeKey('')).toBe(
      `ansvisor-${PROBE_WORKSPACE_ID}/_ansvisor_ownership_check.json`,
    );
  });

  it('stops the connection when the bucket isn’t the workspace’s', () => {
    expect(errorCodeOf({ code: 'bucket_not_verified' })).toBe('bucket_not_verified');
    expect(isConnectionError('bucket_not_verified')).toBe(true);
  });
});

describe('competitor sentiment in the files (00688)', () => {
  const row = {
    ...ROW,
    competitor_mentions: [
      {
        competitor_id: 'c1',
        name: 'Rival',
        mention_count: 1,
        mention_position: 2,
        sentiment: 'negative',
        sentiment_reason: 'Pricey.',
      },
      { competitor_id: 'c2', name: 'Other', mention_count: 1, mention_position: 3 },
    ],
  };

  it('gives each competitor its sentiment and reason, null when not analysed', () => {
    const r = answerRecord(row, BRAND, PROMPT, 1);
    expect(r.competitors[0]).toMatchObject({ sentiment: 'negative', sentiment_reason: 'Pricey.' });
    expect(r.competitors[1]).toMatchObject({ sentiment: null, sentiment_reason: null });
  });

  it('leaves them out when the brand’s analysis is off', () => {
    const r = answerRecord(row, BRAND, PROMPT, 1, false);
    expect(r.competitors[0]).toMatchObject({ sentiment: null, sentiment_reason: null });
  });

  it('adds competitor_sentiments as the CSV’s last column', () => {
    expect(ANSWER_CSV_HEADERS.at(-1)).toBe('competitor_sentiments');
  });
});
