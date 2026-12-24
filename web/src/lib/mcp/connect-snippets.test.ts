import { describe, expect, it } from 'vitest';
import {
  claudeCodeSignInCommand,
  cursorKeySnippet,
  vscodeInstallLink,
  vscodeKeySnippet,
  vscodeSignInSnippet,
} from './connect-snippets';

/**
 * The Connect AI apps window's setups hold no key: Claude Code signs in,
 * Cursor reads ANSVISOR_TOKEN, VS Code asks for the key (as the MCP guide).
 */
const URL = 'https://app.ansvisor.com/api/mcp';

describe('connect snippets', () => {
  it('adds Claude Code with no header, so it signs in', () => {
    expect(claudeCodeSignInCommand(URL)).toBe(
      'claude mcp add --transport http ansvisor https://app.ansvisor.com/api/mcp',
    );
  });

  it('has Cursor read the key from ANSVISOR_TOKEN', () => {
    expect(JSON.parse(cursorKeySnippet(URL))).toEqual({
      mcpServers: {
        ansvisor: { url: URL, headers: { Authorization: 'Bearer ${env:ANSVISOR_TOKEN}' } },
      },
    });
  });

  it('has VS Code ask for the key, as a password', () => {
    const config = JSON.parse(vscodeKeySnippet(URL));
    expect(config.inputs).toEqual([
      {
        type: 'promptString',
        id: 'ansvisor-token',
        description: 'Ansvisor API key',
        password: true,
      },
    ]);
    expect(config.servers.ansvisor).toEqual({
      type: 'http',
      url: URL,
      headers: { Authorization: 'Bearer ${input:ansvisor-token}' },
    });
  });

  it('has VS Code sign in: no header, and a one-click install link with the server', () => {
    expect(JSON.parse(vscodeSignInSnippet(URL))).toEqual({
      servers: { ansvisor: { type: 'http', url: URL } },
    });
    const link = vscodeInstallLink(URL);
    expect(link.startsWith('vscode:mcp/install?')).toBe(true);
    expect(JSON.parse(decodeURIComponent(link.split('?')[1]))).toEqual({
      name: 'ansvisor',
      type: 'http',
      url: URL,
    });
    expect(vscodeInstallLink(URL, true).startsWith('vscode-insiders:mcp/install?')).toBe(true);
  });
});
