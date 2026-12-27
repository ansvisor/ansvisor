import type { NextConfig } from 'next';
import createNextIntlPlugin from 'next-intl/plugin';

const withNextIntl = createNextIntlPlugin('./src/i18n/request.ts');

const nextConfig: NextConfig = {
  // The production build doesn't type-check again: CI's `yarn typecheck`
  // job checks every commit, and Release ships only a commit whose CI
  // passed. The check is the build's heaviest step; on Vercel's build
  // machine, smaller than CI's runner, it is the likely reason two
  // production builds failed on 13 Dec 2026 while CI's build passed.
  typescript: { ignoreBuildErrors: true },
  // Keeps the production build inside Vercel's 8 GB build machine. On 27 Dec
  // 2026 a build ran out of memory there after compiling for 22 minutes.
  // Measured on CI's runner (#4079): the peak goes from about 6.8 GB to
  // 5.3 GB, and the build takes about a minute either way.
  experimental: {
    // Without the cache on disk; compiling from it was no faster on CI.
    turbopackFileSystemCacheForBuild: false,
    // One worker reads the pages' data while the compiler still holds its
    // memory, not one per core.
    cpus: 1,
  },
  // The Docker image (web/Dockerfile) runs the self-contained server that
  // `output: 'standalone'` writes to .next/standalone; its builder stage sets
  // NEXT_OUTPUT. Other builds (Vercel, `yarn build`) keep the default output.
  output: process.env.NEXT_OUTPUT === 'standalone' ? 'standalone' : undefined,
  // Chat's PDF downloads (CHAT-06 item 32) render on the server with
  // @react-pdf/renderer, which reads Inter from public/fonts at run time:
  // the package stays outside the server bundle, and the fonts go with the
  // routes that write a PDF (Vercel serves public/ from its CDN only).
  serverExternalPackages: ['@react-pdf/renderer'],
  outputFileTracingIncludes: {
    '/api/chat/runs/[id]/export': ['./public/fonts/**/*'],
    '/api/chat/conversations/[id]/export': ['./public/fonts/**/*'],
    '/api/chat/runs/[id]/files/[n]': ['./public/fonts/**/*'],
    '/api/chat/files/[id]': ['./public/fonts/**/*'],
    '/api/chat/files/zip': ['./public/fonts/**/*'],
    // The free report card's PDF, for the API server's e-mail.
    '/api/internal/report-card/pdf': ['./public/fonts/**/*'],
  },
  // Baseline security headers on all routes; OAuth consent pages (#2141) get
  // stricter headers so another site can't frame the Allow button, cache the
  // page, or receive a referrer.
  async headers() {
    const baseline = [
      { key: 'X-Content-Type-Options', value: 'nosniff' },
      { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
    ];
    const consent = [
      { key: 'X-Frame-Options', value: 'DENY' },
      { key: 'Content-Security-Policy', value: "frame-ancestors 'none'" },
      { key: 'Referrer-Policy', value: 'no-referrer' },
      { key: 'Cache-Control', value: 'no-store' },
    ];
    return [
      { source: '/:path*', headers: baseline },
      { source: '/oauth/:path*', headers: consent },
      { source: '/:locale/oauth/:path*', headers: consent },
    ];
  },
  // MCP over OAuth (#2141): the discovery documents sit at the root's
  // /.well-known, where RFC 9728 and RFC 8414 put them, and so does OpenAI's
  // domain check for the ChatGPT app; their handlers are API routes. The
  // proxy skips both (a dot in the path, /api).
  async rewrites() {
    return [
      {
        source: '/.well-known/oauth-protected-resource/api/mcp',
        destination: '/api/oauth/protected-resource',
      },
      {
        source: '/.well-known/oauth-protected-resource',
        destination: '/api/oauth/protected-resource',
      },
      { source: '/.well-known/oauth-authorization-server', destination: '/api/oauth/metadata' },
      {
        source: '/.well-known/openai-apps-challenge',
        destination: '/api/well-known/openai-apps-challenge',
      },
    ];
  },
  // The Prompts area has a route per view (PROMPT-001). Older links and
  // bookmarks — /dashboard/prompts and its ?tab= / ?view= shapes — land on
  // the matching route; their other query params come along.
  async redirects() {
    const base = '/dashboard/prompts';
    return [
      {
        source: base,
        has: [{ type: 'query', key: 'tab', value: 'fanout' }],
        destination: `${base}/fan-outs`,
        permanent: false,
      },
      {
        source: base,
        has: [{ type: 'query', key: 'tab', value: 'insights' }],
        destination: `${base}/insights`,
        permanent: false,
      },
      {
        source: base,
        has: [{ type: 'query', key: 'view', value: 'suggestions' }],
        destination: `${base}/suggestions`,
        permanent: false,
      },
      { source: base, destination: `${base}/tracked`, permanent: false },
    ];
  },
};

export default withNextIntl(nextConfig);
