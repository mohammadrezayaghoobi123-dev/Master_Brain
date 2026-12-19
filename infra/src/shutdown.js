'use strict';

function createShutdown({ getServer, pool, logger, timeoutMs = 10000, onTimeout = () => process.exit(1) }) {
  let shutdownPromise;

  return function shutdown() {
    if (shutdownPromise) return shutdownPromise;

    shutdownPromise = (async () => {
      logger.info('Shutting down...');

      const forceTimer = setTimeout(() => {
        logger.error('Graceful shutdown timed out');
        const server = getServer();
        if (server && typeof server.closeAllConnections === 'function') {
          server.closeAllConnections();
        }
        onTimeout();
      }, timeoutMs);
      forceTimer.unref();

      try {
        const server = getServer();
        if (server && server.listening) {
          await new Promise((resolve, reject) => {
            server.close((error) => {
              if (error) reject(error);
              else resolve();
            });
            if (typeof server.closeIdleConnections === 'function') {
              server.closeIdleConnections();
            }
          });
        }

        await pool.end();
        logger.info('Shutdown complete');
      } catch (error) {
        logger.error({ code: error && error.code }, 'Graceful shutdown failed');
        throw error;
      } finally {
        clearTimeout(forceTimer);
      }
    })();

    return shutdownPromise;
  };
}

module.exports = { createShutdown };