import { describe, it, expect, beforeEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import express from 'express';
import http from 'node:http';
import {
  PROMETHEUS_CONTENT_TYPE,
  createHttpMetricsMiddleware,
  createMetricsHandler,
  createMetricsRegistry,
  isMetricsEnabled,
  metricsPort,
  normalizeRoutePath,
  startInternalMetricsServer,
} from './metrics.js';

function startTestServer(app) {
  return new Promise((resolve) => {
    const srv = http.createServer(app);
    srv.listen(0, '127.0.0.1', () => {
      const { port } = srv.address();
      resolve({
        url: `http://127.0.0.1:${port}`,
        close: () => new Promise((done) => srv.close(done)),
      });
    });
  });
}

describe('Prometheus metrics (issue #3485)', () => {
  let registry;

  beforeEach(() => {
    registry = createMetricsRegistry();
  });

  it('is disabled by default and parses optional METRICS_PORT safely', () => {
    expect(isMetricsEnabled({})).toBe(false);
    expect(isMetricsEnabled({ METRICS_ENABLED: 'false' })).toBe(false);
    expect(isMetricsEnabled({ METRICS_ENABLED: 'true' })).toBe(true);

    expect(metricsPort({})).toBeNull();
    expect(metricsPort({ METRICS_PORT: 'not-a-port' })).toBeNull();
    expect(metricsPort({ METRICS_PORT: '99999' })).toBeNull();
    expect(metricsPort({ METRICS_PORT: '9464' })).toBe(9464);
  });

  it('normalizes routes to low-cardinality labels and strips IDs', () => {
    expect(
      normalizeRoutePath({ baseUrl: '/api/brands', route: { path: '/:brandId/prompts' } }, 200),
    ).toBe('/api/brands/:brandId/prompts');

    expect(
      normalizeRoutePath({ path: '/api/brands/550e8400-e29b-41d4-a716-446655440000/runs/42' }, 200),
    ).toBe('/api/brands/:id/runs/:id');

    expect(normalizeRoutePath({ path: '/wp-admin/secret-probe-123' }, 404)).toBe('/unmatched');
  });

  it('returns 404 when disabled, 503 when unbound without token, and 401/200 with bearer auth', async () => {
    const env = { METRICS_ENABLED: 'false' };
    const app = express();
    app.get('/metrics', createMetricsHandler({ registry, env }));
    const srv = await startTestServer(app);

    try {
      const disabledRes = await fetch(`${srv.url}/metrics`);
      expect(disabledRes.status).toBe(404);

      // Enabled on main port without a bearer token fails closed with 503.
      env.METRICS_ENABLED = 'true';
      const noTokenRes = await fetch(`${srv.url}/metrics`);
      expect(noTokenRes.status).toBe(503);

      // With a bearer token configured, missing or wrong tokens return 401.
      env.METRICS_BEARER_TOKEN = 'super-secret-scrape-token';
      const missingAuth = await fetch(`${srv.url}/metrics`);
      expect(missingAuth.status).toBe(401);

      const wrongAuth = await fetch(`${srv.url}/metrics`, {
        headers: { Authorization: 'Bearer wrong-token' },
      });
      expect(wrongAuth.status).toBe(401);

      const okRes = await fetch(`${srv.url}/metrics`, {
        headers: { Authorization: 'Bearer super-secret-scrape-token' },
      });
      expect(okRes.status).toBe(200);
      expect(okRes.headers.get('content-type')).toBe(PROMETHEUS_CONTENT_TYPE);
      const body = await okRes.text();
      expect(body).toContain('# TYPE ansvisor_http_requests_total counter');
      expect(body).toContain('# TYPE process_resident_memory_bytes gauge');
    } finally {
      await srv.close();
    }
  });

  it('records HTTP requests, histograms, background jobs, and tracking run durations', async () => {
    const env = { METRICS_ENABLED: 'true', METRICS_BEARER_TOKEN: 'tok' };
    const app = express();
    app.use(createHttpMetricsMiddleware(registry));
    app.get('/api/brands/:brandId', (_req, res) => res.status(200).json({ ok: true }));
    app.get(
      '/metrics',
      createMetricsHandler({
        registry,
        env,
        slotCounts: () => ({ active: 2, draining: 3, waitingToDrain: 1 }),
      }),
    );

    const srv = await startTestServer(app);
    try {
      await fetch(`${srv.url}/api/brands/550e8400-e29b-41d4-a716-446655440000`);
      await fetch(`${srv.url}/api/brands/11111111-2222-3333-4444-555555555555`);
      await fetch(`${srv.url}/does-not-exist-random-probe`);

      registry.recordJobOutcome('tracking', 'completed');
      registry.recordJobOutcome('tracking', 'failed');
      registry.setActiveJobs('content', 1);
      registry.observeTrackingRunDuration('cron', 'completed', 42.5);

      const res = await fetch(`${srv.url}/metrics`, {
        headers: { Authorization: 'Bearer tok' },
      });
      expect(res.status).toBe(200);
      const text = await res.text();

      // Route parameter IDs must NOT appear in metric labels.
      expect(text).not.toContain('550e8400');
      expect(text).not.toContain('does-not-exist-random-probe');
      expect(text).toContain(
        'ansvisor_http_requests_total{method="GET",route="/api/brands/:brandId",status="200"} 2',
      );
      expect(text).toContain(
        'ansvisor_http_requests_total{method="GET",route="/unmatched",status="404"} 1',
      );
      expect(text).toContain(
        'ansvisor_http_request_duration_seconds_count{method="GET",route="/api/brands/:brandId"} 2',
      );
      expect(text).toContain('ansvisor_jobs_total{type="tracking",outcome="completed"} 1');
      expect(text).toContain('ansvisor_jobs_total{type="tracking",outcome="failed"} 1');
      expect(text).toContain('ansvisor_jobs_active{type="tracking"} 2');
      expect(text).toContain('ansvisor_jobs_active{type="content"} 1');
      expect(text).toContain('ansvisor_tracking_slots{state="draining"} 3');
      expect(text).toContain(
        'ansvisor_tracking_run_duration_seconds_bucket{source="cron",outcome="completed",le="60"} 1',
      );
      expect(text).toContain(
        'ansvisor_tracking_run_duration_seconds_count{source="cron",outcome="completed"} 1',
      );
    } finally {
      await srv.close();
    }
  });

  it('serves /metrics on a dedicated internal port without requiring a bearer token', async () => {
    const env = { METRICS_ENABLED: 'true' };
    const handler = createMetricsHandler({
      registry,
      env,
      requireTokenWhenUnbound: false,
    });
    const internalSrv = startInternalMetricsServer({ port: 0, host: '127.0.0.1', handler });
    await new Promise((resolve) => internalSrv.once('listening', resolve));
    const { port } = internalSrv.address();

    try {
      const ok = await fetch(`http://127.0.0.1:${port}/metrics`);
      expect(ok.status).toBe(200);
      expect(await ok.text()).toContain('process_uptime_seconds');

      const missing = await fetch(`http://127.0.0.1:${port}/other`);
      expect(missing.status).toBe(404);
    } finally {
      await new Promise((done) => internalSrv.close(done));
    }
  });

  it('ships a valid Grafana dashboard JSON referencing exported metrics', () => {
    const here = path.dirname(fileURLToPath(import.meta.url));
    const dashboardPath = path.resolve(here, '../../../docs/self-host/grafana-dashboard.json');
    const dashboard = JSON.parse(readFileSync(dashboardPath, 'utf8'));
    expect(dashboard.title).toContain('Ansvisor');
    expect(Array.isArray(dashboard.panels)).toBe(true);
    expect(dashboard.panels.length).toBeGreaterThanOrEqual(4);
    const serialized = JSON.stringify(dashboard);
    expect(serialized).toContain('ansvisor_http_requests_total');
    expect(serialized).toContain('ansvisor_http_request_duration_seconds_bucket');
    expect(serialized).toContain('ansvisor_jobs_total');
    expect(serialized).toContain('ansvisor_tracking_run_duration_seconds_bucket');
    expect(serialized).toContain('process_resident_memory_bytes');
  });
});
