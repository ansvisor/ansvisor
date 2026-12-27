import { describe, it, expect, vi } from 'vitest';
import { EventEmitter } from 'node:events';
import { registerGracefulShutdown } from './graceful-shutdown.js';

function makeFakeProcess() {
  const proc = new EventEmitter();
  proc.exit = vi.fn();
  return proc;
}

describe('registerGracefulShutdown', () => {
  it('closes io, runs hooks, closes the HTTP server, and exits 0', async () => {
    const proc = makeFakeProcess();
    const io = { close: vi.fn() };
    const hook = vi.fn();
    const server = {
      close: vi.fn((cb) => cb()),
    };
    const log = { info: vi.fn(), error: vi.fn() };

    const shutdown = registerGracefulShutdown({
      server,
      io,
      log,
      onShutdown: [hook],
      proc,
    });

    await shutdown('SIGTERM');

    expect(hook).toHaveBeenCalledTimes(1);
    expect(io.close).toHaveBeenCalledTimes(1);
    expect(server.close).toHaveBeenCalledTimes(1);
    expect(proc.exit).toHaveBeenCalledWith(0);
  });

  it('runs only once when multiple signals arrive', async () => {
    const proc = makeFakeProcess();
    const server = { close: vi.fn((cb) => cb()) };
    const shutdown = registerGracefulShutdown({ server, proc });

    await shutdown('SIGTERM');
    await shutdown('SIGINT');

    expect(server.close).toHaveBeenCalledTimes(1);
    expect(proc.exit).toHaveBeenCalledTimes(1);
  });

  it('exits 1 when server.close reports an error', async () => {
    const proc = makeFakeProcess();
    const log = { info: vi.fn(), error: vi.fn() };
    const server = { close: vi.fn((cb) => cb(new Error('close failed'))) };

    const shutdown = registerGracefulShutdown({ server, log, proc });
    await shutdown('SIGINT');

    expect(proc.exit).toHaveBeenCalledWith(1);
    expect(log.error).toHaveBeenCalled();
  });

  it('continues draining even if a shutdown hook throws', async () => {
    const proc = makeFakeProcess();
    const log = { info: vi.fn(), error: vi.fn() };
    const server = { close: vi.fn((cb) => cb()) };
    const failingHook = vi.fn(() => {
      throw new Error('boom');
    });

    const shutdown = registerGracefulShutdown({
      server,
      log,
      onShutdown: [failingHook],
      proc,
    });
    await shutdown('SIGTERM');

    expect(log.error).toHaveBeenCalled();
    expect(server.close).toHaveBeenCalledTimes(1);
    expect(proc.exit).toHaveBeenCalledWith(0);
  });

  it('force-exits with 1 when the drain timeout fires', async () => {
    vi.useFakeTimers();
    try {
      const proc = makeFakeProcess();
      const log = { info: vi.fn(), error: vi.fn() };
      const server = { close: vi.fn() };

      const shutdown = registerGracefulShutdown({
        server,
        log,
        timeoutMs: 500,
        proc,
      });

      await shutdown('SIGTERM');
      expect(proc.exit).not.toHaveBeenCalled();

      vi.advanceTimersByTime(500);
      expect(proc.exit).toHaveBeenCalledWith(1);
    } finally {
      vi.useRealTimers();
    }
  });
});
