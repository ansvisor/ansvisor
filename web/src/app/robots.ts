import type { MetadataRoute } from 'next';
import { isCloud } from '@/config/plans';
import { COMPARISON_API } from '@/lib/public-tools/compare-readiness';
import { PUBLIC_TOOLS, publicToolPath } from '@/lib/public-tools/tools';

/**
 * Block search engines from indexing the application subdomain.
 *
 * The marketing site at `ansvisor.com` is hosted separately (Webflow) and
 * is the surface that should be indexed. The Next.js app at `app.ansvisor.com`
 * is the authenticated product UI and provides no value in search, but for the
 * free public tools (lib/public-tools/tools.ts), which are open on the cloud.
 * Their scripts and styles are too, so a search engine can draw the page; each
 * still answers with the noindex header (web/vercel.json). So does a shared
 * comparison's preview image, which social sites fetch only where robots.txt
 * lets them.
 */
export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      {
        userAgent: '*',
        ...(isCloud() && {
          allow: [
            ...PUBLIC_TOOLS.map((t) => publicToolPath(t.slug)),
            `${COMPARISON_API}/`,
            '/_next/static/',
          ],
        }),
        disallow: '/',
      },
    ],
  };
}
