/**
 * GET /api/mcp/answers
 *
 * The MCP's REST surface path for the raw-answers endpoint; the handler is
 * `/api/v1/answers`, the canonical public path, with the same `ans_` key auth.
 */
export { GET } from '@/app/api/v1/answers/route';
