import { Router } from 'express';
import type { Response } from 'express';
import settings from '../settings.js';
import { checkAuth } from '../lib/basic-auth.js';
import { sendCmd } from '../lib/amp-control.js';
import type { AmpCommandOptions } from '../lib/amp-control.js';

const router = Router();

const ampHost: string | undefined = settings.ampControl?.[0]?.host;

router.all('*', checkAuth(settings));

router.get('/', (_req, res) => {
  res.render('amp/index', {
    title: 'Amp Control',
    ampHost,
    urlPrefix: settings.urlPrefix,
  });
});

router.get('/error', (_req, res) => {
  res.render('amp/index', {
    title: 'Amp Control',
    error: true,
    ampHost,
    urlPrefix: settings.urlPrefix,
  });
});

router.get('/:cmd', (req, res) => {
  const cmd = req.params.cmd;

  if (!ampHost) {
    sendError(res, 'Amp host is not configured');
    return;
  }

  const options: AmpCommandOptions = {};
  if (cmd === 'volup' || cmd === 'voldown') {
    options.amount = 5;
  }

  sendCmd(ampHost, cmd, options)
    .then(() => sendSuccess(res))
    .catch((e) => sendError(res, e));
});

function sendSuccess(res: Response): Response {
  res.redirect(`${settings.urlPrefix || ''}/amp/`);
  return res;
}

function sendError(res: Response, _msg: unknown): Response {
  res.redirect(`${settings.urlPrefix || ''}/amp/error`);
  return res;
}

/** Express router exposing the amplifier web UI and command endpoints (`/amp/:cmd`). */
export default router;
