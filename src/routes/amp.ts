import { Router } from 'express';
import type { Request, Response } from 'express';
import settings from '../settings.js';
import { checkAuth } from '../lib/basic-auth.js';
import { sendCmd } from '../lib/amp-control.js';
import type { AmpCommandOptions } from '../lib/amp-control.js';

const router = Router();

function getDefaultAmpHost(): string | undefined {
  return settings.ampControl?.[0]?.host;
}

router.all('*', checkAuth(settings));

router.get('/', (_req, res) => {
  res.render('amp/index', {
    title: 'Amp Control',
    ampHost: getDefaultAmpHost(),
    urlPrefix: settings.urlPrefix,
  });
});

router.get('/error', (_req, res) => {
  res.render('amp/index', {
    title: 'Amp Control',
    error: true,
    ampHost: getDefaultAmpHost(),
    urlPrefix: settings.urlPrefix,
  });
});

router.get('/api/info', (_req, res) => {
  const amps = settings.ampControl ?? [];
  const host = getDefaultAmpHost() ?? null;
  res.json({
    status: 'success',
    configured: Boolean(host),
    host,
    amps,
  });
});

router.post('/api/command/:cmd', (req: Request, res: Response) => {
  const cmd = String(req.params.cmd || '');
  const body = (req.body && typeof req.body === 'object' ? req.body : {}) as {
    amount?: number | string;
    host?: string;
  };

  const configuredAmps = settings.ampControl ?? [];
  let targetHost: string | undefined;
  if (typeof body.host === 'string' && body.host.trim() !== '') {
    const requestedHost = body.host.trim();
    const matched = configuredAmps.find((ac) => ac.host === requestedHost);
    if (!matched) {
      res.status(400).json({ status: 'error', error: 'Requested amp host is not configured' });
      return;
    }
    targetHost = matched.host;
  } else {
    targetHost = getDefaultAmpHost();
  }

  if (!targetHost) {
    res.status(400).json({ status: 'error', error: 'Amp host is not configured' });
    return;
  }

  const options: AmpCommandOptions = {};
  if (cmd === 'volup' || cmd === 'voldown') {
    options.amount = body.amount ?? 5;
  }

  sendCmd(targetHost, cmd, options)
    .then((result) => {
      res.json({ status: 'success', cmd, host: targetHost, result });
    })
    .catch((err: unknown) => {
      const msg = err instanceof Error ? err.message : String(err);
      res.status(500).json({ status: 'error', error: msg });
    });
});

router.get('/:cmd', (req, res) => {
  const cmd = req.params.cmd;
  const ampHost = getDefaultAmpHost();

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

/** Express router exposing the amplifier web UI, JSON API (`/amp/api/*`), and command endpoints (`/amp/:cmd`). */
export default router;
