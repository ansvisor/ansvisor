/**
 * Graceful shutdown handler for SIGTERM / SIGINT.
 *
 * Closes Socket.IO and the HTTP server so in-flight requests can finish before
 * exiting, clears registered cleanup callbacks, and enforces a hard timeout so
 * a stuck connection cannot keep the process alive past the orchestrator's
 * grace period.
 */
export function registerGracefulShutdown({
  server,
  io,
  log,
  onShutdown = [],
  timeoutMs = 10_000,
  proc = process,
}) {
  let shuttingDown = false;

  async function shutdown(signal) {
    if (shuttingDown) return;
    shuttingDown = true;

    log?.info?.({ signal }, 'shutdown signal received; draining connections');

    const timer = setTimeout(() => {
      log?.error?.({ signal, timeoutMs }, 'graceful shutdown timed out; forcing exit');
      proc.exit(1);
    }, timeoutMs);
    timer.unref?.();

    for (const fn of onShutdown) {
      try {
        await fn();
      } catch (err) {
        log?.error?.({ err }, 'shutdown hook failed');
      }
    }

    try {
      if (io && typeof io.close === 'function') {
        io.close();
      }
    } catch (err) {
      log?.error?.({ err }, 'failed to close Socket.IO server');
    }

    server.close((err) => {
      clearTimeout(timer);
      if (err) {
        log?.error?.({ err }, 'HTTP server close error');
        proc.exit(1);
        return;
      }
      log?.info?.({ signal }, 'graceful shutdown complete');
      proc.exit(0);
    });
  }

  proc.on('SIGTERM', () => {
    void shutdown('SIGTERM');
  });
  proc.on('SIGINT', () => {
    void shutdown('SIGINT');
  });

  return shutdown;
}
