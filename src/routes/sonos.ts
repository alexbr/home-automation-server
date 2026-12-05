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

    this.router.get('/art', (req, res) => {
      void this.artHandler(req, res);
    });

    this.router.get('*', (req, res) => {
      this.requestHandler(req, res);
    });
  }

  /**
   * Same-origin proxy for local Sonos player artwork paths (`/getaa...` or `/img...`)
   * so mixed-content/LAN browser requests load reliably via the automation server.
   */
  async artHandler(req: Request, res: Response): Promise<void> {
    const rawPath = typeof req.query.path === 'string' ? req.query.path : '';
    const room = typeof req.query.room === 'string' ? req.query.room : '';

    if (
      !rawPath
      || (!rawPath.startsWith('/getaa') && !rawPath.startsWith('/img'))
      || rawPath.includes('..')
      || rawPath.includes('://')
    ) {
      this.sendResponse(res, 400, { status: 'error', error: 'Invalid art path' });
      return;
    }

    const player = room ? this.discovery.getPlayer(room) : this.discovery.getAnyPlayer();
    if (!player || !player.baseUrl) {
      this.sendResponse(res, 404, { status: 'error', error: 'Sonos player not found' });
      return;
    }

    try {
      const baseOrigin = new URL(player.baseUrl).origin;
      const targetUrl = new URL(rawPath, player.baseUrl);
      if (targetUrl.origin !== baseOrigin) {
        this.sendResponse(res, 400, { status: 'error', error: 'Invalid art origin' });
        return;
      }

      const upstream = await fetch(targetUrl.toString());
      if (!upstream.ok) {
        this.sendResponse(res, upstream.status, { status: 'error', error: `Upstream art HTTP ${upstream.status}` });
        return;
      }

      const contentType = upstream.headers.get('content-type') || 'image/jpeg';
      const bytes = Buffer.from(await upstream.arrayBuffer());
      if (bytes.length === 0 || !contentType.toLowerCase().startsWith('image/')) {
        this.sendResponse(res, 404, { status: 'error', error: 'Upstream art is not an image' });
        return;
      }

      res.status(200);
      res.setHeader('Content-Type', contentType);
      res.setHeader('Cache-Control', 'public, max-age=3600');
      res.send(bytes);
    } catch (error: unknown) {
      logger.error('Failed to proxy Sonos artwork', error);
      this.sendResponse(res, 502, { status: 'error', error: 'Failed to fetch Sonos artwork' });
    }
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
