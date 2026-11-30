import { error as _error, info, debug } from '../lib/logger.js';
import { createServer } from 'http';
import { createServer as createHttpsServer } from 'https';
import type { ServerOptions } from 'https';
import { readFileSync } from 'fs';
import app from '../app.js';
import settings from '../settings.js';

// Get port from environment and store in Express.
const port = normalizePort(settings.port || '3000');
const securePort = normalizePort(settings.securePort || '5006');
app.set('port', port);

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

  const secureServer = createHttpsServer(options, app);
  secureServer.listen(securePort, () => {
    info('https server listening on port', securePort);
  });
}

const server = createServer(app);

// Listen on provided port, on all network interfaces.
server.listen(port);
server.on('error', onError);
server.on('listening', onListening);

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
    case 'EADDRINUSE':
      console.error(bind + ' is already in use');
      process.exit(1);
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
