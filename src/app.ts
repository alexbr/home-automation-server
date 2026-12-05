import express from 'express';
import type { NextFunction, Request, Response } from 'express';
import path from 'path';
import loggerWare from 'morgan';
import cookieParser from 'cookie-parser';
import logger from './lib/logger.js';
import { createIndexRouter } from './routes/index.js';
import Sonos from './routes/sonos.js';
import amp from './routes/amp.js';
import hs100 from './routes/hs100.js';
import homeAssistant, { closeHomeAssistantBridge } from './routes/home-assistant.js';
import SonosAlexa from './routes/sonos-alexa.js';
import SonosAPI from './lib/sonos-api.js';
import RoomServiceHelper from './lib/room-service-helper.js';
import DashboardSettingsHelper from './lib/dashboard-settings-helper.js';
import settings from './settings.js';
import SonosSystem from 'sonos-discovery';
import dirname from './lib/helpers/dirname.js';

// Compiled to dist/app.js -> project root is one directory up
const projectRoot = path.resolve(dirname(import.meta.url), '..');

logger.info('log level', process.env.NODE_LOG_LEVEL);

const discovery = new SonosSystem(settings);
const sonosApi = new SonosAPI(settings);
const roomServiceHelper = new RoomServiceHelper();
const dashboardSettingsHelper = new DashboardSettingsHelper();

const app = express();

app.use(loggerWare('dev'));

// view engine setup
app.set('views', path.join(projectRoot, 'views'));
app.set('view engine', 'pug');

// Skip body parsers for /sonos-alexa so ask-sdk-express-adapter can verify the raw request body
const jsonParser = express.json();
const urlencodedParser = express.urlencoded({ extended: false });
app.use((req, res, next) => {
  if (req.path === '/sonos-alexa' || req.path.startsWith('/sonos-alexa/')) {
    return next();
  }
  return jsonParser(req, res, (err) => {
    if (err) {
      return next(err);
    }
    return urlencodedParser(req, res, next);
  });
});
app.use(cookieParser());
app.use(express.static(path.join(projectRoot, 'static')));

// Enable CORS requests
app.all('*', (req, res, next) => {
  res.set('Access-Control-Allow-Methods', 'POST, GET, OPTIONS');
  res.set('Access-Control-Allow-Origin', '*');

  const acrh = req.headers['access-control-request-headers'];
  if (acrh) {
    res.set('Access-Control-Allow-Headers', Array.isArray(acrh) ? acrh.join(', ') : acrh);
  }

  next();
});

app.use('/', createIndexRouter(dashboardSettingsHelper));

// Sonos via Echo w/ Lambda
// Serve up static files from the webroot
const sonosStatic = express.static(settings.webroot + '/sonos');
const sonos = new Sonos(discovery, sonosApi);
app.use('/sonos', sonosStatic, sonos.getRouter());

const sonosAlexa = new SonosAlexa(discovery, {
  handlerDeps: {
    sonosApi,
    roomServiceHelper,
  },
});
app.use('/sonos-alexa', sonosStatic, sonosAlexa.getRouter());

// Amp control
app.use('/amp', amp);

// TP-Link HS-100
app.use('/hs100', hs100);

// Home Assistant proxy
app.use('/ha', homeAssistant);

interface HttpError extends Error {
  status?: number;
}

// catch 404 and forward to error handler
app.use((_req, _res, next) => {
  const err: HttpError = new Error('Not Found');
  err.status = 404;
  next(err);
});

// error handler
app.use((err: HttpError, req: Request, res: Response, next: NextFunction) => {
  void next;
  logger.error('an error occurred', err);

  // set locals, only providing error in development
  res.locals.title = 'Error';
  res.locals.message = err.message;
  res.locals.error = req.app.get('env') === 'development' ? err : {};
  res.locals.urlPrefix = settings.urlPrefix;

  // render the error page
  res.status(err.status || 500);
  res.render('error');
});

/**
 * Releases shared background resources (such as MySQL connection pools) during graceful shutdown.
 */
export async function shutdownResources(): Promise<void> {
  closeHomeAssistantBridge();
  await Promise.all([roomServiceHelper.close(), dashboardSettingsHelper.close()]);
}

export default app;
