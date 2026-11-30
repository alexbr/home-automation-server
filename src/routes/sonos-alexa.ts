import { Router } from 'express';
import type { RequestHandler } from 'express';
import Ask from 'ask-sdk-core';
import type { Skill } from 'ask-sdk-core';
import AskExpress from 'ask-sdk-express-adapter';
import type { ExpressAdapter as ExpressAdapterType } from 'ask-sdk-express-adapter';
import AlexaHandler from '../lib/sonos-alexa-handlers.js';
import type { AlexaHandlerDeps } from '../lib/sonos-alexa-handlers.js';
import settings from '../settings.js';
import logger from '../lib/logger.js';
import type { SonosDiscovery } from '../types/index.js';

const { SkillBuilders } = Ask;
const { ExpressAdapter } = AskExpress;

/** Configuration overrides for constructing a `SonosAlexa` route adapter. */
export interface SonosAlexaOptions {
  /** Override Alexa Skill ID verification (`null` disables check; defaults to `settings.appId`). */
  appId?: string | null;
  /** Override `Signature-256` request signature verification (defaults to `settings.alexaVerifySignature ?? true`). */
  verifySignature?: boolean;
  /** Override 150s request timestamp verification (defaults to `settings.alexaVerifyTimestamp ?? true`). */
  verifyTimestamp?: boolean;
  /** Optional dependency overrides for `AlexaHandler` (used for sharing instances or unit testing). */
  handlerDeps?: AlexaHandlerDeps;
}

/**
 * Express router wrapper that hosts the ASK SDK v2 custom skill via `ask-sdk-express-adapter`.
 */
class SonosAlexa {
  router: Router;
  alexaHandler: AlexaHandler;
  skill: Skill;
  adapter: ExpressAdapterType;

  /** Builds the ASK SDK v2 `Skill`, wraps it in `ExpressAdapter`, and registers the `POST /` route. */
  constructor(discovery: SonosDiscovery, options: SonosAlexaOptions = {}) {
    this.router = Router();
    this.alexaHandler = new AlexaHandler(discovery, options.handlerDeps);

    const skillBuilder = SkillBuilders.custom()
      .addRequestHandlers(...this.alexaHandler.getRequestHandlers())
      .addRequestInterceptors(...this.alexaHandler.getRequestInterceptors())
      .addResponseInterceptors(...this.alexaHandler.getResponseInterceptors())
      .addErrorHandlers(this.alexaHandler.getErrorHandler());

    const appId = options.appId !== undefined ? options.appId : settings.appId;
    if (appId) {
      skillBuilder.withSkillId(appId);
    }

    this.skill = skillBuilder.create();

    const verifySignature = options.verifySignature !== undefined
      ? options.verifySignature
      : (settings.alexaVerifySignature !== undefined ? settings.alexaVerifySignature : true);
    const verifyTimestamp = options.verifyTimestamp !== undefined
      ? options.verifyTimestamp
      : (settings.alexaVerifyTimestamp !== undefined ? settings.alexaVerifyTimestamp : true);

    this.adapter = new ExpressAdapter(this.skill, verifySignature, verifyTimestamp);
    this.registerRequestHandler();
  }

  /** Mounts error-logging middleware and `ExpressAdapter` request handlers on `POST /`. */
  registerRequestHandler(): void {
    const logAdapterErrors: RequestHandler = (_req, res, next) => {
      const originalSend = res.send.bind(res);
      res.send = ((body?: unknown) => {
        if (res.statusCode >= 400) {
          logger.error(`Alexa request rejected with HTTP ${res.statusCode}:`, body);
        }
        return originalSend(body);
      }) as typeof res.send;
      next();
    };

    this.router.post('/', logAdapterErrors, ...this.adapter.getRequestHandlers());
  }

  /** Returns the configured Express `Router` for mounting at `/sonos-alexa`. */
  getRouter(): Router {
    return this.router;
  }
}

export default SonosAlexa;
