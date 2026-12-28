// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest';
import { chatAppOrigin } from './app-origin';

/**
 * Where a downloaded file's links to app pages point: the address people
 * open the app at, not the one the server listens on (a container's id in
 * Docker).
 */

const inDocker = new Request('http://3f2a9c1b7d4e:3000/api/chat/runs/1/export?format=md');

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('chatAppOrigin', () => {
  it("is the app's own address, whatever host the server listens on", () => {
    vi.stubEnv('NEXT_PUBLIC_APP_URL', 'https://ansvisor.example.com');
    expect(chatAppOrigin(inDocker)).toBe('https://ansvisor.example.com');
  });

  it('keeps a port and drops a path or a closing slash', () => {
    vi.stubEnv('NEXT_PUBLIC_APP_URL', ' http://localhost:8080/ ');
    expect(chatAppOrigin(inDocker)).toBe('http://localhost:8080');
    vi.stubEnv('NEXT_PUBLIC_APP_URL', 'https://example.com/ansvisor/');
    expect(chatAppOrigin(inDocker)).toBe('https://example.com');
  });

  it("falls back to the request's address when none is set or it isn't a web address", () => {
    const local = new Request('http://localhost:3000/api/chat/files/zip');
    vi.stubEnv('NEXT_PUBLIC_APP_URL', '');
    expect(chatAppOrigin(local)).toBe('http://localhost:3000');
    vi.stubEnv('NEXT_PUBLIC_APP_URL', 'app.example.com');
    expect(chatAppOrigin(local)).toBe('http://localhost:3000');
    vi.stubEnv('NEXT_PUBLIC_APP_URL', 'javascript:alert(1)');
    expect(chatAppOrigin(local)).toBe('http://localhost:3000');
  });
});
