import { inspect } from 'util';

type LogLevelName = 'TRACE' | 'DEBUG' | 'INFO' | 'WARN' | 'ERROR';

const LOG_LEVEL: Readonly<Record<LogLevelName, number>> = Object.freeze({
  TRACE: 10,
  DEBUG: 20,
  INFO: 30,
  WARN: 40,
  ERROR: 50,
});

function isValidLevel(level: LogLevelName): boolean {
  const configuredLogLevel = (process.env.NODE_LOG_LEVEL || 'info').toUpperCase() as LogLevelName;
  const threshold = LOG_LEVEL[configuredLogLevel] ?? LOG_LEVEL.INFO;
  return LOG_LEVEL[level] >= threshold;
}

function log(level: LogLevelName, ...args: unknown[]): void {
  if (!isValidLevel(level)) {
    return;
  }

  const errors = args.filter((x): x is Error => x instanceof Error);
  const objects = args.filter((x): x is object => !(x instanceof Error) && x instanceof Object);
  const message = args.filter((x) => !(x instanceof Object)).join(' ');
  const output = [
    new Date().toISOString(),
    level,
    message,
  ];

  console.log(output.join(' '));
  errors.forEach((x) => console.log('  ' + x.stack));
  objects.forEach((x) => console.log('  ' + inspect(x)));
}

/** Logs a message at `TRACE` level (controlled by `NODE_LOG_LEVEL`). */
export const trace = (...args: unknown[]): void => log('TRACE', ...args);
/** Logs a message at `DEBUG` level (controlled by `NODE_LOG_LEVEL`). */
export const debug = (...args: unknown[]): void => log('DEBUG', ...args);
/** Logs a message at `INFO` level (controlled by `NODE_LOG_LEVEL`, default). */
export const info = (...args: unknown[]): void => log('INFO', ...args);
/** Logs a message at `WARN` level. */
export const warn = (...args: unknown[]): void => log('WARN', ...args);
/** Logs a message or `Error` stack trace at `ERROR` level. */
export const error = (...args: unknown[]): void => log('ERROR', ...args);

/** Structured console logger supporting `TRACE`, `DEBUG`, `INFO`, `WARN`, and `ERROR` levels. */
const logger = {
  trace,
  debug,
  info,
  warn,
  error,
};

export default logger;
