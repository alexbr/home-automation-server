// @ts-check
'use strict';

import { Router } from 'express';
import Ask from 'ask-sdk-core';
import AskExpress from 'ask-sdk-express-adapter';
import AlexaHandler from '../lib/sonos-alexa-handlers.js';
import settings from '../settings.js';
import logger from '../lib/logger.js';

const { SkillBuilders } = Ask;
const { ExpressAdapter } = AskExpress;

/**
 * @typedef {Object} SonosAlexaOptions
 * @property {string | null} [appId]
 * @property {boolean} [verifySignature]
 * @property {boolean} [verifyTimestamp]
 * @property {{ sonosApi?: any, roomServiceHelper?: any, ampSendCmd?: any }} [handlerDeps]
 */

class SonosAlexa {
  /**
   * @param {any} discovery
   * @param {SonosAlexaOptions} [options]
   */
  constructor(discovery, options = {}) {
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

  registerRequestHandler() {
    /** @type {import('express').RequestHandler} */
    const logAdapterErrors = (_req, res, next) => {
      const originalSend = res.send.bind(res);
      res.send = (body) => {
        if (res.statusCode >= 400) {
          logger.error(`Alexa request rejected with HTTP ${res.statusCode}:`, body);
        }
        return originalSend(body);
      };
      next();
    };

    this.router.post('/', logAdapterErrors, ...this.adapter.getRequestHandlers());
  }

  getRouter() {
    return this.router;
  }
}

export default SonosAlexa;
