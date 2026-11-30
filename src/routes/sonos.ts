import { Router } from 'express';
import type { Request, Response } from 'express';
import settings from '../settings.js';
import logger from '../lib/logger.js';
import SonosAPI from '../lib/sonos-api.js';
import { checkAuth } from '../lib/basic-auth.js';
import type { SonosDiscovery } from '../types/index.js';

/**
 * Express router wrapper exposing the `/sonos` HTTP control API and documentation dashboard.
 */
class Sonos {
  router: Router = Router();
  discovery: SonosDiscovery;
  api: SonosAPI;

  /**
   * Creates a `Sonos` route handler bound to the given discovery system and optional shared `SonosAPI`.
   */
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

  /** Returns the configured Express `Router` for mounting at `/sonos`. */
  getRouter(): Router {
    return this.router;
  }

  /** Serializes `body` as UTF-8 JSON and writes it with the given HTTP status code. */
  sendResponse(res: Response, code: number, body: unknown): void {
    const jsonResponse = JSON.stringify(body);
    res.statusCode = code;
    res.setHeader('Content-Length', Buffer.byteLength(jsonResponse));
    res.setHeader('Content-Type', 'application/json;charset=utf-8');
    res.write(Buffer.from(jsonResponse));
    res.end();
  }

  /** Parses `/:room/:action/:values*` or `/:action/:values*` paths and dispatches them through `SonosAPI`. */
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
      .then((response: unknown) => {
        let output: unknown = response;
        if (!response || (response as object).constructor?.name === 'IncomingMessage') {
          output = { status: 'success' };
        } else if (
          Array.isArray(response)
          && response.length > 0
          && (response[0] as object | undefined)?.constructor?.name === 'IncomingMessage'
        ) {
          output = { status: 'success' };
        }

        this.sendResponse(res, 200, output);
      })
      .catch((error: unknown) => {
        logger.error(error);
        const err = error instanceof Error ? error : undefined;
        this.sendResponse(res, 500, {
          status: 'error',
          error: err ? err.message : error,
          stack: err ? err.stack : undefined,
        });
      });
  }
}

export default Sonos;
