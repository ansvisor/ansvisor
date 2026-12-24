/**
 * Opt-in Prometheus metrics exporter (text exposition format 0.0.4).
 *
 * Disabled by default (`METRICS_ENABLED=true` to enable). Designed for
 * self-hosted deployments with zero extra runtime dependencies and strict
 * low-cardinality route labels.
 */

import http from 'node:http';
import { webhookSecretsMatch } from './webhook-secret.js';

export const PROMETHEUS_CONTENT_TYPE = 'text/plain; version=0.0.4; charset=utf-8';

export const HTTP_DURATION_BUCKETS = [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10];
export const TRACKING_DURATION_BUCKETS = [1, 5, 15, 30, 60, 120, 300, 600, 1800, 3600];

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const NUMERIC_ID_RE = /^\d+$/;
const LONG_TOKEN_RE = /^[A-Za-z0-9_-]{20,}$/;

export function isMetricsEnabled(env = process.env) {
  return env.METRICS_ENABLED === 'true';
}

export function metricsBearerToken(env = process.env) {
  return (env.METRICS_BEARER_TOKEN || '').trim();
}

export function metricsPort(env = process.env) {
  const raw = (env.METRICS_PORT || '').trim();
  if (!/^\d+$/.test(raw)) return null;
  const port = Number(raw);
  return port > 0 && port <= 65535 ? port : null;
}

export function metricsHost(env = process.env) {
  return (env.METRICS_HOST || '127.0.0.1').trim() || '127.0.0.1';
}

function escapeLabelValue(value) {
  return String(value).replace(/\\/g, '\\\\').replace(/\n/g, '\\n').replace(/"/g, '\\"');
}

function formatLabels(labels) {
  const entries = Object.entries(labels || {});
  if (entries.length === 0) return '';
  const body = entries.map(([k, v]) => `${k}="${escapeLabelValue(v)}"`).join(',');
  return `{${body}}`;
}

function labelKey(labels) {
  return Object.entries(labels || {})
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([k, v]) => `${k}=${v}`)
    .join('\x1f');
}

/**
 * Normalize an Express request path to a low-cardinality route label.
 *
 * Uses the matched Express route pattern (`baseUrl + route.path`) when
 * available. For unmatched routes (such as 404 probes), collapses to
 * `/unmatched` so arbitrary URL paths cannot cause label explosion.
 */
export function normalizeRoutePath(req, statusCode) {
  if (req?.route?.path) {
    const routePath = typeof req.route.path === 'string' ? req.route.path : String(req.route.path);
    const full = `${req.baseUrl || ''}${routePath}`;
    return full.replace(/\/+/g, '/') || '/';
  }

  if (statusCode === 404) return '/unmatched';

  const rawPath = (req?.path || req?.url || '/').split('?')[0];
  const segments = rawPath.split('/').map((seg) => {
    if (!seg) return seg;
    if (UUID_RE.test(seg) || NUMERIC_ID_RE.test(seg) || LONG_TOKEN_RE.test(seg)) {
      return ':id';
    }
    return seg;
  });
  return segments.join('/').replace(/\/+/g, '/') || '/';
}

export function createMetricsRegistry() {
  const httpRequests = new Map();
  const httpDuration = new Map();
  const jobTotals = new Map();
  const activeJobs = new Map();
  const trackingDuration = new Map();

  function recordHttpRequest({ method, route, status, durationSeconds }) {
    const normalizedMethod = String(method || 'UNKNOWN').toUpperCase();
    const normalizedRoute = String(route || '/unmatched');
    const statusStr = String(status || 0);

    const reqLabels = { method: normalizedMethod, route: normalizedRoute, status: statusStr };
    const reqKey = labelKey(reqLabels);
    const prevReq = httpRequests.get(reqKey);
    httpRequests.set(reqKey, { labels: reqLabels, value: (prevReq?.value || 0) + 1 });

    if (Number.isFinite(durationSeconds) && durationSeconds >= 0) {
      const durLabels = { method: normalizedMethod, route: normalizedRoute };
      const durKey = labelKey(durLabels);
      let entry = httpDuration.get(durKey);
      if (!entry) {
        entry = {
          labels: durLabels,
          buckets: new Array(HTTP_DURATION_BUCKETS.length).fill(0),
          sum: 0,
          count: 0,
        };
        httpDuration.set(durKey, entry);
      }
      for (let i = 0; i < HTTP_DURATION_BUCKETS.length; i++) {
        if (durationSeconds <= HTTP_DURATION_BUCKETS[i]) {
          entry.buckets[i] += 1;
        }
      }
      entry.sum += durationSeconds;
      entry.count += 1;
    }
  }

  function recordJobOutcome(type, outcome) {
    const labels = { type: String(type || 'unknown'), outcome: String(outcome || 'unknown') };
    const key = labelKey(labels);
    const prev = jobTotals.get(key);
    jobTotals.set(key, { labels, value: (prev?.value || 0) + 1 });
  }

  function setActiveJobs(type, count) {
    const labels = { type: String(type || 'unknown') };
    activeJobs.set(labelKey(labels), { labels, value: Math.max(0, Number(count) || 0) });
  }

  function observeTrackingRunDuration(source, outcome, durationSeconds) {
    if (!Number.isFinite(durationSeconds) || durationSeconds < 0) return;
    const labels = { source: String(source || 'unknown'), outcome: String(outcome || 'unknown') };
    const key = labelKey(labels);
    let entry = trackingDuration.get(key);
    if (!entry) {
      entry = {
        labels,
        buckets: new Array(TRACKING_DURATION_BUCKETS.length).fill(0),
        sum: 0,
        count: 0,
      };
      trackingDuration.set(key, entry);
    }
    for (let i = 0; i < TRACKING_DURATION_BUCKETS.length; i++) {
      if (durationSeconds <= TRACKING_DURATION_BUCKETS[i]) {
        entry.buckets[i] += 1;
      }
    }
    entry.sum += durationSeconds;
    entry.count += 1;
  }

  function reset() {
    httpRequests.clear();
    httpDuration.clear();
    jobTotals.clear();
    activeJobs.clear();
    trackingDuration.clear();
  }

  function render({ slotCounts } = {}) {
    const lines = [];

    // HTTP request counter
    lines.push(
      '# HELP ansvisor_http_requests_total Total HTTP requests handled by the API server.',
    );
    lines.push('# TYPE ansvisor_http_requests_total counter');
    for (const { labels, value } of httpRequests.values()) {
      lines.push(`ansvisor_http_requests_total${formatLabels(labels)} ${value}`);
    }

    // HTTP request duration histogram
    lines.push('# HELP ansvisor_http_request_duration_seconds HTTP request duration in seconds.');
    lines.push('# TYPE ansvisor_http_request_duration_seconds histogram');
    for (const entry of httpDuration.values()) {
      for (let i = 0; i < HTTP_DURATION_BUCKETS.length; i++) {
        lines.push(
          `ansvisor_http_request_duration_seconds_bucket${formatLabels({
            ...entry.labels,
            le: HTTP_DURATION_BUCKETS[i],
          })} ${entry.buckets[i]}`,
        );
      }
      lines.push(
        `ansvisor_http_request_duration_seconds_bucket${formatLabels({
          ...entry.labels,
          le: '+Inf',
        })} ${entry.count}`,
      );
      lines.push(
        `ansvisor_http_request_duration_seconds_sum${formatLabels(entry.labels)} ${entry.sum}`,
      );
      lines.push(
        `ansvisor_http_request_duration_seconds_count${formatLabels(entry.labels)} ${entry.count}`,
      );
    }

    // Background job outcomes
    lines.push('# HELP ansvisor_jobs_total Total background jobs processed by type and outcome.');
    lines.push('# TYPE ansvisor_jobs_total counter');
    for (const { labels, value } of jobTotals.values()) {
      lines.push(`ansvisor_jobs_total${formatLabels(labels)} ${value}`);
    }

    // Active jobs gauge
    lines.push('# HELP ansvisor_jobs_active Currently active background jobs by type.');
    lines.push('# TYPE ansvisor_jobs_active gauge');
    const slots = typeof slotCounts === 'function' ? slotCounts() : null;
    if (slots) {
      lines.push(`ansvisor_jobs_active{type="tracking"} ${slots.active}`);
    }
    for (const { labels, value } of activeJobs.values()) {
      if (slots && labels.type === 'tracking') continue;
      lines.push(`ansvisor_jobs_active${formatLabels(labels)} ${value}`);
    }

    // Tracking slot states
    if (slots) {
      lines.push('# HELP ansvisor_tracking_slots Current tracking job slot counts by state.');
      lines.push('# TYPE ansvisor_tracking_slots gauge');
      lines.push(`ansvisor_tracking_slots{state="active"} ${slots.active}`);
      lines.push(`ansvisor_tracking_slots{state="draining"} ${slots.draining}`);
      lines.push(`ansvisor_tracking_slots{state="waiting_to_drain"} ${slots.waitingToDrain}`);
    }

    // Tracking run duration histogram
    lines.push(
      '# HELP ansvisor_tracking_run_duration_seconds Tracking job execution duration in seconds.',
    );
    lines.push('# TYPE ansvisor_tracking_run_duration_seconds histogram');
    for (const entry of trackingDuration.values()) {
      for (let i = 0; i < TRACKING_DURATION_BUCKETS.length; i++) {
        lines.push(
          `ansvisor_tracking_run_duration_seconds_bucket${formatLabels({
            ...entry.labels,
            le: TRACKING_DURATION_BUCKETS[i],
          })} ${entry.buckets[i]}`,
        );
      }
      lines.push(
        `ansvisor_tracking_run_duration_seconds_bucket${formatLabels({
          ...entry.labels,
          le: '+Inf',
        })} ${entry.count}`,
      );
      lines.push(
        `ansvisor_tracking_run_duration_seconds_sum${formatLabels(entry.labels)} ${entry.sum}`,
      );
      lines.push(
        `ansvisor_tracking_run_duration_seconds_count${formatLabels(entry.labels)} ${entry.count}`,
      );
    }

    // Process metrics
    const mem = process.memoryUsage();
    const cpu = process.cpuUsage();
    lines.push('# HELP process_resident_memory_bytes Resident memory size in bytes.');
    lines.push('# TYPE process_resident_memory_bytes gauge');
    lines.push(`process_resident_memory_bytes ${mem.rss}`);

    lines.push('# HELP nodejs_heap_size_used_bytes Process heap space used in bytes.');
    lines.push('# TYPE nodejs_heap_size_used_bytes gauge');
    lines.push(`nodejs_heap_size_used_bytes ${mem.heapUsed}`);

    lines.push('# HELP nodejs_heap_size_total_bytes Process heap space total in bytes.');
    lines.push('# TYPE nodejs_heap_size_total_bytes gauge');
    lines.push(`nodejs_heap_size_total_bytes ${mem.heapTotal}`);

    lines.push('# HELP nodejs_external_memory_bytes Node.js external memory size in bytes.');
    lines.push('# TYPE nodejs_external_memory_bytes gauge');
    lines.push(`nodejs_external_memory_bytes ${mem.external}`);

    lines.push('# HELP process_cpu_user_seconds_total Total user CPU time spent in seconds.');
    lines.push('# TYPE process_cpu_user_seconds_total counter');
    lines.push(`process_cpu_user_seconds_total ${(cpu.user / 1e6).toFixed(6)}`);

    lines.push('# HELP process_cpu_system_seconds_total Total system CPU time spent in seconds.');
    lines.push('# TYPE process_cpu_system_seconds_total counter');
    lines.push(`process_cpu_system_seconds_total ${(cpu.system / 1e6).toFixed(6)}`);

    lines.push('# HELP process_uptime_seconds Process uptime in seconds.');
    lines.push('# TYPE process_uptime_seconds gauge');
    lines.push(`process_uptime_seconds ${process.uptime().toFixed(3)}`);

    return `${lines.join('\n')}\n`;
  }

  return {
    recordHttpRequest,
    recordJobOutcome,
    setActiveJobs,
    observeTrackingRunDuration,
    render,
    reset,
  };
}

export const metricsRegistry = createMetricsRegistry();

/**
 * Express middleware that observes request counts and durations with
 * low-cardinality route labels. Skips `/metrics` scrapes.
 */
export function createHttpMetricsMiddleware(registry = metricsRegistry) {
  return (req, res, next) => {
    if (req.path === '/metrics') return next();
    const startNs = process.hrtime.bigint();
    res.on('finish', () => {
      const elapsedSeconds = Number(process.hrtime.bigint() - startNs) / 1e9;
      registry.recordHttpRequest({
        method: req.method,
        route: normalizeRoutePath(req, res.statusCode),
        status: res.statusCode,
        durationSeconds: elapsedSeconds,
      });
    });
    return next();
  };
}

function extractBearerToken(authorizationHeader) {
  if (typeof authorizationHeader !== 'string') return '';
  if (!authorizationHeader.startsWith('Bearer ')) return '';
  return authorizationHeader.slice('Bearer '.length).trim();
}

/**
 * Express / Node HTTP handler for `GET /metrics`.
 *
 * - Disabled (`404`) unless `METRICS_ENABLED=true`.
 * - On the main API port (`requireTokenWhenUnbound: true`), refuses with `503`
 *   if `METRICS_BEARER_TOKEN` is unset so metrics cannot accidentally be
 *   exposed publicly without authentication.
 * - When `METRICS_BEARER_TOKEN` is configured, requires a matching
 *   `Authorization: Bearer <token>` header (constant-time comparison).
 */
export function createMetricsHandler({
  registry = metricsRegistry,
  env = process.env,
  slotCounts,
  requireTokenWhenUnbound = true,
} = {}) {
  return (req, res) => {
    if (!isMetricsEnabled(env)) {
      res.statusCode = 404;
      res.setHeader('Content-Type', 'text/plain; charset=utf-8');
      res.end('Not Found\n');
      return;
    }

    const expectedToken = metricsBearerToken(env);
    if (expectedToken) {
      const provided = extractBearerToken(req.headers?.authorization);
      if (!webhookSecretsMatch(expectedToken, provided)) {
        res.statusCode = 401;
        res.setHeader('WWW-Authenticate', 'Bearer realm="metrics"');
        res.setHeader('Content-Type', 'text/plain; charset=utf-8');
        res.end('Unauthorized\n');
        return;
      }
    } else if (requireTokenWhenUnbound) {
      res.statusCode = 503;
      res.setHeader('Content-Type', 'text/plain; charset=utf-8');
      res.end('Metrics require METRICS_BEARER_TOKEN on the public port or METRICS_PORT.\n');
      return;
    }

    const body = registry.render({ slotCounts });
    res.statusCode = 200;
    res.setHeader('Content-Type', PROMETHEUS_CONTENT_TYPE);
    res.setHeader('Cache-Control', 'no-store');
    res.end(body);
  };
}

/**
 * Start a dedicated internal HTTP server exposing only `GET /metrics`
 * when `METRICS_PORT` is configured.
 */
export function startInternalMetricsServer({ port, host = '127.0.0.1', handler, log }) {
  const metricsServer = http.createServer((req, res) => {
    const pathname = (req.url || '/').split('?')[0];
    if (req.method !== 'GET' || pathname !== '/metrics') {
      res.statusCode = 404;
      res.setHeader('Content-Type', 'text/plain; charset=utf-8');
      res.end('Not Found\n');
      return;
    }
    handler(req, res);
  });

  metricsServer.listen(port, host, () => {
    log?.info({ host, port }, 'internal Prometheus metrics server listening');
  });

  return metricsServer;
}
