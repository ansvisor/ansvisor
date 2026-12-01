/**
 * The setups the Connect AI apps window shows before anyone has a key, so
 * none holds one: Claude Code signs in (no header), Cursor reads the key from
 * an environment variable and VS Code asks for it the first time it
 * connects. They match docs/guides/mcp-server.mdx. The setups with a fresh
 * key filled in, shown once at creation, are in ./client-setup.
 */

/** Claude Code, signing in: run /mcp afterwards and sign in in the browser. */
export function claudeCodeSignInCommand(url: string): string {
  return `claude mcp add --transport http ansvisor ${url}`;
}

/** Cursor, ~/.cursor/mcp.json: the key from ANSVISOR_TOKEN. */
export function cursorKeySnippet(url: string): string {
  return JSON.stringify(
    {
      mcpServers: {
        ansvisor: { url, headers: { Authorization: 'Bearer ${env:ANSVISOR_TOKEN}' } },
      },
    },
    null,
    2,
  );
}

/** VS Code, .vscode/mcp.json: VS Code asks for the key and keeps it. */
export function vscodeKeySnippet(url: string): string {
  return JSON.stringify(
    {
      inputs: [
        {
          type: 'promptString',
          id: 'ansvisor-token',
          description: 'Ansvisor API key',
          password: true,
        },
      ],
      servers: {
        ansvisor: {
          type: 'http',
          url,
          headers: { Authorization: 'Bearer ${input:ansvisor-token}' },
        },
      },
    },
    null,
    2,
  );
}
