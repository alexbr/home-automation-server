import { Router } from 'express';
import type { Response } from 'express';
import { Client } from 'tplink-smarthome-api';
import { info as _info, warn, error as _error } from '../lib/logger.js';
import settings from '../settings.js';
import { checkAuth } from '../lib/basic-auth.js';
import type { TplinkPlug } from '../types/index.js';

const router = Router();
const client = new Client({ debug: true });

interface PlugData {
  name: string;
  host: string;
  info?: unknown;
  state?: boolean;
}

// Find plugs
const plugs: Record<string, TplinkPlug> = {};
client
  .startDiscovery()
  .on('plug-new', (plug: TplinkPlug) => {
    _info(`found plug ${plug.name} at ${plug.host}`);
    plugs[plug.name] = plug;
  })
  .on('plug-offline', (plug: TplinkPlug) => {
    warn('plug offline', plug);
    delete plugs[plug.name];
  });

router.all('*', checkAuth(settings));

router.get('/', (_req, res) => {
  getAllPlugsData()
    .then((plugsData) => {
      res.render('hs100/index', {
        title: 'HS100',
        plugsData,
        urlPrefix: settings.urlPrefix,
      });
    })
    .catch((err: unknown) => sendError(res, err instanceof Error ? err.message : String(err)));
});

router.get('/info', (_req, res) => {
  getAllPlugsData()
    .then((plugsData) => sendSuccess(res, plugsData))
    .catch((err: unknown) => sendError(res, err instanceof Error ? err.message : String(err)));
});

router.get('/:plugname/state', (req, res) => {
  const plugname = req.params.plugname;
  if (!plugname) {
    return sendError(res, 'Plug name is required.');
  }

  const plug = plugs[plugname];
  if (!plug) {
    return sendError(res, `Plug ${plugname} not found.`);
  }

  return getPlugData(plug)
    .then((plugData) => sendSuccess(res, { state: plugData.state }))
    .catch((err: unknown) => sendError(res, err instanceof Error ? err.message : String(err)));
});

router.get('/:plugname/:state', (req, res) => {
  const plugname = req.params.plugname;
  let state = req.params.state;

  if (!plugname || !state) {
    return sendError(res, 'Plug name and state are required.');
  }

  const plug = plugs[plugname];
  if (!plug) {
    return sendError(res, `Plug ${plugname} not found.`);
  }

  state = state.toLowerCase();
  const enabled = state === 'true' || state === 't' || state === 'on';

  return plug
    .setPowerState(enabled)
    .then(() => getPlugData(plug))
    .then((plugData) => sendSuccess(res, { state: plugData.state }))
    .catch((err: unknown) => sendError(res, err instanceof Error ? err.message : String(err)));
});

router.get('/:plugname', (req, res) => {
  const plugname = req.params.plugname;
  const plug = plugs[plugname];
  if (!plug) {
    return sendError(res, `Plug ${plugname} not found.`);
  }

  return getPlugData(plug)
    .then((plugData) => sendSuccess(res, plugData))
    .catch((err: unknown) => sendError(res, err instanceof Error ? err.message : String(err)));
});

async function getAllPlugsData(): Promise<Record<string, PlugData>> {
  const plugsData: Record<string, PlugData> = {};
  const promises = Object.values(plugs).map(async (plug) => {
    try {
      const plugData = await getPlugData(plug);
      plugsData[plugData.name] = plugData;
    } catch (err: unknown) {
      warn(`Failed to query plug ${plug.name} (${plug.host})`, err);
      plugsData[plug.name] = {
        name: plug.name,
        host: plug.host,
        state: undefined,
      };
    }
  });

  await Promise.all(promises);
  return plugsData;
}

async function getPlugData(plug: TplinkPlug): Promise<PlugData> {
  const promises: Promise<void>[] = [];
  const plugData: PlugData = {
    name: plug.name,
    host: plug.host,
  };

  warn('getting plug data', plug.name, plug.host);

  promises.push(
    plug.getInfo({ timeout: 3000 }).then((info: unknown) => {
      _info('got plug data', plug.name);
      plugData.info = info;
    })
  );

  promises.push(
    plug.getPowerState({ timeout: 3000 }).then((state: boolean) => {
      _info('got plug state', plug.name, state);
      plugData.state = state;
    })
  );

  await Promise.all(promises);
  return plugData;
}

function sendSuccess(res: Response, data: unknown = {}): Response {
  res.status(200);
  res.json({ status: 'success', result: data });
  return res;
}

function sendError(res: Response, msg: string): Response {
  _error('error', msg);

  res.status(500);
  res.json({ status: 'failure', error: msg });
  return res;
}

/** Express router managing TP-Link HS100 smart plug discovery, status queries, and power control (`/hs100`). */
export default router;
