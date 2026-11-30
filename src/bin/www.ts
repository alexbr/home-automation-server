import { error as _error, info, debug } from '../lib/logger.js';
import { createServer } from 'http';
import type { Server as HttpServer } from 'http';
import { createServer as createHttpsServer } from 'https';
import type { Server as HttpsServer, ServerOptions } from 'https';
import { readFileSync } from 'fs';
import app, { shutdownResources } from '../app.js';
import settings from '../settings.js';

// Get port from environment and store in Express.
const port = normalizePort(settings.port || '3000');
const securePort = normalizePort(settings.securePort || '5006');
app.set('port', port);

let secureServer: HttpsServer | undefined;

if (settings.https) {
  const options: ServerOptions = {};
  if (settings.https.pfx) {
    options.pfx = readFileSync(settings.https.pfx);
    options.passphrase = settings.https.passphrase;
  } else if (settings.https.key && settings.https.cert) {
    options.key = readFileSync(settings.https.key);
    options.cert = readFileSync(settings.https.cert);
  } else {
    _error('Insufficient configuration for https');
  }

  secureServer = createHttpsServer(options, app);
  secureServer.listen(securePort, () => {
    info('https server listening on port', securePort);
  });
}

const server: HttpServer = createServer(app);

// Listen on provided port, on all network interfaces.
server.listen(port);
server.on('error', onError);
server.on('listening', onListening);

let isShuttingDown = false;

function closeServer(srv: HttpServer | HttpsServer): Promise<void> {
  return new Promise((resolve) => {
    srv.close(() => resolve());
  });
}

async function gracefulShutdown(signal: string): Promise<void> {
  if (isShuttingDown) {
    return;
  }
  isShuttingDown = true;
  info(`Received ${signal}, shutting down gracefully...`);

  const forceExitTimer = setTimeout(() => {
    _error('Graceful shutdown timed out, forcing exit');
    process.exit(1);
  }, 10_000);
  forceExitTimer.unref();

  try {
    const closeTasks: Promise<void>[] = [closeServer(server)];
    if (secureServer) {
      closeTasks.push(closeServer(secureServer));
    }
    await Promise.all(closeTasks);
    await shutdownResources();
    info('Shutdown complete');
    process.exit(0);
  } catch (err) {
    _error('Error during graceful shutdown', err);
    process.exit(1);
  }
}

process.on('SIGTERM', () => {
  void gracefulShutdown('SIGTERM');
});
process.on('SIGINT', () => {
  void gracefulShutdown('SIGINT');
});

function normalizePort(val: string | number): string | number | false {
  const parsedPort = parseInt(String(val), 10);

  if (isNaN(parsedPort)) {
    // named pipe
    return String(val);
  }

  if (parsedPort >= 0) {
    // port number
    return parsedPort;
  }

  return false;
}

function onError(error: NodeJS.ErrnoException): void {
  if (error.syscall !== 'listen') {
    throw error;
  }

  const bind = typeof port === 'string' ? 'Pipe ' + port : 'Port ' + port;

  switch (error.code) {
    case 'EACCES':
      console.error(bind + ' requires elevated privileges');
      process.exit(1);
      break;
    case 'EADDRINUSE':
      console.error(bind + ' is already in use');
      process.exit(1);
      break;
    default:
      throw error;
  }
}

function onListening(): void {
  const addr = server.address();
  const bind = typeof addr === 'string'
    ? 'pipe ' + addr
    : 'port ' + (addr ? addr.port : port);
  debug('Listening on ' + bind);
}

process.on('unhandledRejection', (err) => {
  _error(err);
});
