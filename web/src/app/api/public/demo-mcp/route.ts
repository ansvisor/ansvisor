import { isCloud } from '@/config/plans';
import { demoMcpNotAllowed, demoMcpPreflight, handleDemoMcp } from '@/lib/public-demo/mcp/http';

/**
 * POST /api/public/demo-mcp: the demo MCP server (#3840), the sample brand's
 * reads for anyone, with no key. Its own address under /api/public, where the
 * app's open endpoints are, so everything under /api/mcp keeps asking for
 * one. Like the demo page, part of Ansvisor Cloud.
 */
export const dynamic = 'force-dynamic';
export const maxDuration = 10;

const onCloud = (answer: () => Response | Promise<Response>) =>
  isCloud() ? answer() : Response.json({ error: 'Not found' }, { status: 404 });

export const POST = (req: Request) => onCloud(() => handleDemoMcp(req));
export const OPTIONS = () => onCloud(demoMcpPreflight);
export const GET = () => onCloud(demoMcpNotAllowed);
export const DELETE = () => onCloud(demoMcpNotAllowed);
