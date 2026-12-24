/**
 * What a person copies into Cloudflare, Vercel or Fastly to send AI-bot requests
 * (AT-010, spec §6.1 options B, C and D), built when the connection is made so
 * the secret is in it once:
 *
 *   * a Cloudflare Logpush job on the http_requests dataset, filtered at the
 *     edge to user agents on the bot list (only matching lines are sent),
 *     posting to /bots/ingest with the secret as a header;
 *   * a Vercel drain (logs, JSON) to /bots/ingest with the secret as a
 *     custom header. Vercel sends every request log; the server filters
 *     them, under the raw-record cap;
 *   * a Fastly HTTPS log stream, using FASTLY_LOG_FORMAT and the same
 *     bearer-secret authentication. Fastly sends every request log; the
 *     server verifies and filters them, under the raw-record cap.
 *
 *   * an Amazon Data Firehose HTTP endpoint for CloudFront standard logs v2
 *     (cloudFrontFirehose, #2166), with the secret as the access key.
 *
 * The Worker (option A) is bot-worker-script.js.
 */

import { AI_BOTS } from './ai-bots.js';

/**
 * Fastly HTTPS logging endpoint format (#2164). `time.start.sec` is emitted
 * as epoch seconds; the parser accepts it alongside the other sender times.
 * The URL is the request path, paired with its host so the ingest pipeline
 * can enforce the brand's domain. The server still verifies the user agent
 * and source IP.
 */
export const FASTLY_LOG_FORMAT = `{
  "timestamp": "%{time.start.sec}V",
  "client_ip": "%{req.http.Fastly-Client-IP}V",
  "host": "%{if(req.http.Fastly-Orig-Host, req.http.Fastly-Orig-Host, req.http.Host)}V",
  "request_user_agent": "%{json.escape(req.http.User-Agent)}V",
  "url": "%{json.escape(req.url)}V",
  "response_status": %{resp.status}V,
  "country": "%{client.geo.country_code}V"
}`;

/** The http_requests fields bot-log-formats.js reads. */
export const LOGPUSH_FIELDS = [
  'ClientRequestUserAgent',
  'ClientIP',
  'ClientRequestHost',
  'ClientRequestURI',
  'EdgeResponseStatus',
  'EdgeStartTimestamp',
  'ClientCountry',
];

/** A Logpush job's settings for the Cloudflare API or dashboard. */
export function logpushJob({ endpoint, secret }) {
  return {
    dataset: 'http_requests',
    destination_conf: `${endpoint}?header_Authorization=${encodeURIComponent(`Bearer ${secret}`)}`,
    output_options: { field_names: LOGPUSH_FIELDS, timestamp_format: 'rfc3339' },
    filter: JSON.stringify({
      where: {
        or: AI_BOTS.map((bot) => ({
          key: 'ClientRequestUserAgent',
          operator: 'contains',
          value: bot.userAgent,
        })),
      },
    }),
    // Small files: each upload stays well under the endpoint's limits
    // (bot-log-formats.js: 16 MB inflated, 20,000 lines).
    max_upload_bytes: 5_000_000,
    max_upload_records: 10_000,
  };
}

/** A Netlify log drain's settings (Enterprise plans): endpoint, format and header. */
export function netlifyLogDrain({ endpoint, secret }) {
  return {
    endpoint,
    format: 'json',
    headers: [`Authorization: Bearer ${secret}`],
  };
}

/**
 * The DataStream 2 fields the Akamai reader uses (#2165). Each one is a data
 * set field to tick in the stream's Data sets tab.
 */
export const AKAMAI_DATASTREAM_FIELDS = [
  'reqTimeSec',
  'cliIP',
  'UA',
  'reqHost',
  'reqPath',
  'queryStr',
  'statusCode',
  'country',
];

/**
 * An Akamai DataStream 2 custom HTTPS destination's settings (#2165).
 * DataStream won't send a custom Authorization header, so the secret goes as
 * the Basic authentication password; the receiver reads it from there.
 */
export function akamaiDataStream({ endpoint, secret }) {
  return {
    endpoint,
    format: 'json',
    authentication: 'basic',
    username: 'ansvisor',
    password: secret,
    fields: AKAMAI_DATASTREAM_FIELDS,
  };
}

/** A Vercel drain's settings (Team Settings › Drains › Add Drain › Logs). */
export function vercelDrain({ endpoint, secret }) {
  return {
    endpoint,
    format: 'json',
    headers: [`Authorization: Bearer ${secret}`],
    sources: ['static', 'lambda', 'edge', 'external', 'redirect'],
  };
}

/**
 * The CloudFront standard log v2 fields the CloudFront reader uses (#2166),
 * by the names CloudFront gives them in JSON output. Each one is ticked in
 * the distribution's Logging › Field selection.
 */
export const CLOUDFRONT_LOG_FIELDS = [
  'timestamp(ms)',
  'c-ip',
  'cs(User-Agent)',
  'x-host-header',
  'cs-uri-stem',
  'cs-uri-query',
  'sc-status',
  'c-country',
];

/**
 * AWS CloudFront through Amazon Data Firehose (#2166): a Firehose stream in
 * us-east-1 (CloudFront delivers standard logs v2 only to a stream there)
 * with an HTTP endpoint destination, then the distribution's standard
 * logging v2 sent to that stream as JSON. All of it is set up in the AWS
 * console. Firehose sends the destination's access key in its
 * X-Amz-Firehose-Access-Key header, where the receiver reads the secret. A
 * 1 MiB buffer keeps each delivery well under the endpoint's limits
 * (bot-log-formats.js: 20 MB, 20,000 lines).
 */
export function cloudFrontFirehose({ endpoint, secret }) {
  return {
    endpoint,
    accessKey: secret,
    region: 'us-east-1',
    contentEncoding: 'GZIP',
    bufferSizeMiB: 1,
    bufferIntervalSeconds: 60,
    outputFormat: 'JSON',
    fields: CLOUDFRONT_LOG_FIELDS,
  };
}
