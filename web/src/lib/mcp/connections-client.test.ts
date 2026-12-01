import { describe, expect, it } from 'vitest';
import { connectAppOf, type ConnectedAppRow } from './connections-client';

/** Which app of the Connect AI apps window a connection is. */
const row = (over: Partial<ConnectedAppRow>): ConnectedAppRow => ({
  id: 'g',
  name: null,
  host: 'example.com',
  recognised: false,
  loopback: false,
  scopes: ['mcp:read'],
  created_at: '2026-11-29T10:00:00Z',
  last_used_at: null,
  ...over,
});

describe('connectAppOf', () => {
  it('knows Claude and ChatGPT by the host Ansvisor checked, not by their name', () => {
    expect(connectAppOf(row({ name: 'Claude', host: 'claude.ai', recognised: true }))).toBe(
      'claude',
    );
    expect(connectAppOf(row({ name: 'ChatGPT', host: 'chatgpt.com', recognised: true }))).toBe(
      'chatgpt',
    );
    expect(connectAppOf(row({ name: 'Claude', host: 'evil.example' }))).toBe('other');
  });

  it('labels editors by the name they registered with', () => {
    expect(
      connectAppOf(row({ name: 'Visual Studio Code', host: '127.0.0.1', loopback: true })),
    ).toBe('vscode');
    expect(connectAppOf(row({ name: 'Cursor' }))).toBe('cursor');
    expect(connectAppOf(row({ name: 'MCP Inspector' }))).toBe('other');
  });
});
