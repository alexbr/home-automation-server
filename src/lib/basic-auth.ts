import type { RequestHandler } from 'express';
import { warn } from './logger.js';
import { parse } from 'basic-auth';
import type { Settings } from '../types/index.js';

/**
 * Creates Express middleware enforcing HTTP Basic Authentication when `settings.auth` is configured.
 * Passes requests straight through when `settings.auth` is omitted.
 */
export function checkAuth(settings: Settings): RequestHandler {
  return (req, res, next) => {
    if (!settings.auth) {
      next();
      return;
    }

    const { username, password } = settings.auth;
    const creds = req.headers.authorization
      ? parse(req.headers.authorization)
      : undefined;

    if (!creds || creds.name !== username || creds.pass !== password) {
      warn(`access denied for user ${creds?.name ?? 'none given'} from ${req.headers['x-forwarded-for']}`);
      res.status(401);
      res.set('WWW-Authenticate', 'Basic realm=Authorization Required');
      res.end('Access denied');
      return;
    }

    next();
  };
}
