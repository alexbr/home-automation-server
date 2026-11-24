'use strict';

import _  from 'lodash';
import { warn } from './logger.js';
import { parse } from 'basic-auth';

export function checkAuth(settings) {
  return (req, res, next) => {
    if (settings.auth) {
      const { username, password } = settings.auth;
      const creds = req.headers.authorization ?
        parse(req.headers.authorization) : undefined;

      if (!creds
        || creds.name !== username
        || creds.pass !== password) {
        warn(`access denied for user ${_.get(creds, 'name', 'none given')} from ${req.headers['x-forwarded-for']}`);
        res.status(401);
        res.set('WWW-Authenticate', 'Basic realm=Authorization Required');
        res.end('Access denied');
        return;
      } else {
        next();
      }
    }
  };
}
