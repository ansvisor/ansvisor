import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
  type CallToolResult,
  type Tool,
} from '@modelcontextprotocol/sdk/types.js';
import { z } from 'zod';
import { publicDemoSnapshot } from '../snapshot';
import { DemoRefusal } from './answers';
import { DEMO_TOOLS } from './tools';

/**
 * The demo MCP server (#3840): the sample brand's reads, for anyone, with no
 * key. It takes no auth context, so there is no one's data it could read.
 *
 * On the SDK's low-level Server rather than McpServer, whose answers to a
 * wrong tool name or input quote the caller's text back.
 */

const brand = publicDemoSnapshot().brand.name;

const CONNECT =
  'To see your own brand, sign up at https://app.ansvisor.com/sign-up and connect Ansvisor with your account: https://docs.ansvisor.com/guides/mcp-server';

/** Said with every answer. */
export const SAMPLE_NOTE = `Sample data: ${brand} and its competitors are made up, so say so when you report this. A null field is one the sample doesn't hold. ${CONNECT}`;

const INSTRUCTIONS = [
  `Ansvisor tracks how AI assistants answer about a brand and its competitors, and what to do about it. This is its public demo: read-only sample data about ${brand}, a made-up coffee brand. Start with list_brands to get its id.`,
  "Always say the figures are sample data. Never present them as the user's own brand or as real market data. Nothing here can be changed, run or tracked.",
  CONNECT,
].join('\n\n');

const TOOL_LIST: Tool[] = Object.entries(DEMO_TOOLS).map(([name, tool]) => ({
  name,
  title: tool.title,
  description: tool.description,
  inputSchema: z.toJSONSchema(tool.input, {
    target: 'draft-7',
    io: 'input',
  }) as Tool['inputSchema'],
  annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
}));

const refuse = (text: string): CallToolResult => ({
  content: [{ type: 'text', text: `${text}\n\n${SAMPLE_NOTE}` }],
  isError: true,
});

function callTool(name: string, input: unknown): CallToolResult {
  const tool = Object.hasOwn(DEMO_TOOLS, name) ? DEMO_TOOLS[name] : undefined;
  if (!tool) {
    return refuse(
      `The demo has no such tool. It has: ${Object.keys(DEMO_TOOLS).join(', ')}. The rest come with an Ansvisor account.`,
    );
  }
  const args = tool.input.safeParse(input ?? {});
  if (!args.success) {
    // Our own field names only: an unknown one is never in the schema's issues.
    const fields = [...new Set(args.error.issues.map((i) => String(i.path[0] ?? 'the input')))];
    return refuse(`Not valid: ${fields.join(', ')}. See this tool's input schema.`);
  }
  try {
    const { result, note } = tool.run(args.data as never);
    // The result alone comes first, in the signed-in tool's shape.
    return {
      content: [
        { type: 'text', text: JSON.stringify(result, null, 2) },
        { type: 'text', text: note ? `${note} ${SAMPLE_NOTE}` : SAMPLE_NOTE },
      ],
    };
  } catch (err) {
    return refuse(err instanceof DemoRefusal ? err.message : 'The demo could not answer this.');
  }
}

export function createDemoMcpServer(): Server {
  const server = new Server(
    { name: 'ansvisor-demo', title: 'Ansvisor demo', version: '0.1.0' },
    { capabilities: { tools: {} }, instructions: INSTRUCTIONS },
  );
  server.setRequestHandler(ListToolsRequestSchema, () => ({ tools: TOOL_LIST }));
  server.setRequestHandler(CallToolRequestSchema, ({ params }) =>
    callTool(params.name, params.arguments),
  );
  return server;
}
