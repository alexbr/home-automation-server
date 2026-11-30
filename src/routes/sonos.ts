import { Router } from 'express';
import type { Request, Response } from 'express';
import settings from '../settings.js';
import logger from '../lib/logger.js';
import SonosAPI from '../lib/sonos-api.js';
import { checkAuth } from '../lib/basic-auth.js';
import type { SonosDiscovery } from '../types/index.js';

class Sonos {
  router: Router = Router();
  discovery: SonosDiscovery;
  api: SonosAPI;

  constructor(discovery: SonosDiscovery, api?: SonosAPI) {
    this.discovery = discovery;
    this.api = api ?? new SonosAPI(settings);

    this.router.all('*', checkAuth(settings));

    this.router.get('/', (_req, res) => {
      res.render('sonos/index', {
        title: 'Sonos API',
        urlPrefix: settings.urlPrefix,
      });
    });

    this.router.get('*', (req, res) => {
      this.requestHandler(req, res);
    });
  }

  getRouter(): Router {
    return this.router;
  }

  sendResponse(res: Response, code: number, body: unknown): void {
    const jsonResponse = JSON.stringify(body);
    res.statusCode = code;
    res.setHeader('Content-Length', Buffer.byteLength(jsonResponse));
    res.setHeader('Content-Type', 'application/json;charset=utf-8');
    res.write(Buffer.from(jsonResponse));
    res.end();
  }

  requestHandler(req: Request, res: Response): void {
    if (req.url === '/favicon.ico') {
      res.end();
      return;
    }

    if (this.discovery.zones.length === 0) {
      const msg = 'No sonos system has been discovered.';
      logger.error(msg);
      this.sendResponse(res, 500, { status: 'error', error: msg });
      return;
    }

    const params = req.url.substring(1).split('/');
    let player = this.discovery.getPlayer(decodeURIComponent(params[0]));
    let action: string;
    let values: string[];

    if (player) {
      action = (params[1] || '').toLowerCase();
      values = params.splice(2);
    } else {
      player = this.discovery.getAnyPlayer();
      action = (params[0] || '').toLowerCase();
      values = params.splice(1);
    }

    this.api
      .handleAction({ action, values, player })
      .then((response) => {
        if (!response || response.constructor.name === 'IncomingMessage') {
          response = { status: 'success' };
        } else if (
          Array.isArray(response)
          && response.length > 0
          && response[0].constructor.name === 'IncomingMessage'
        ) {
          response = { status: 'success' };
        }

        this.sendResponse(res, 200, response);
      })
      .catch((error: any) => {
        logger.error(error);
        this.sendResponse(res, 500, {
          status: 'error',
          error: error && error.message ? error.message : error,
          stack: error && error.stack ? error.stack : undefined,
        });
      });
  }
}

export default Sonos;
