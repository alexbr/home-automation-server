import { Router } from 'express';
import type { Request, Response } from 'express';
import settings from '../settings.js';
import { checkAuth } from '../lib/basic-auth.js';
import { fetchJson } from '../lib/helpers/http-fetch.js';
import { HaWebSocketBridge } from '../lib/ha-ws-bridge.js';
import logger from '../lib/logger.js';
import type { HomeAssistantSettings } from '../types/index.js';

/** Default Home Assistant domains exposed when `settings.homeAssistant.entities` is omitted. */
export const DEFAULT_HA_DOMAINS = [
  'light',
  'switch',
  'fan',
  'input_boolean',
  'scene',
  'script',
  'climate',
  'lock',
  'cover',
  'sensor',
  'binary_sensor',
];

const ALLOWED_HA_SERVICES: Record<string, Set<string>> = {
  light: new Set(['turn_on', 'turn_off', 'toggle']),
  switch: new Set(['turn_on', 'turn_off', 'toggle']),
  fan: new Set(['turn_on', 'turn_off', 'toggle', 'set_percentage']),
  input_boolean: new Set(['turn_on', 'turn_off', 'toggle']),
  scene: new Set(['turn_on']),
  script: new Set(['turn_on', 'toggle']),
  climate: new Set(['set_temperature', 'set_hvac_mode', 'turn_on', 'turn_off']),
  lock: new Set(['lock', 'unlock']),
  cover: new Set(['open_cover', 'close_cover', 'stop_cover', 'toggle']),
};

const EXPOSED_ATTRIBUTE_KEYS = [
  'friendly_name',
  'brightness',
  'supported_color_modes',
  'color_mode',
  'current_temperature',
  'temperature',
  'target_temp_high',
  'target_temp_low',
  'min_temp',
  'max_temp',
  'hvac_modes',
  'hvac_action',
  'unit_of_measurement',
  'device_class',
  'percentage',
  'icon',
] as const;

const ALLOWED_SERVICE_DATA_KEYS = [
  'brightness_pct',
  'brightness',
  'temperature',
  'hvac_mode',
  'percentage',
] as const;

export interface HaRawState {
  entity_id: string;
  state: string;
  attributes?: Record<string, unknown>;
}

/** Lean Home Assistant entity representation returned by `/ha/api/states`. */
export interface HaEntitySummary {
  entity_id: string;
  domain: string;
  state: string;
  friendly_name: string;
  attributes: Record<string, unknown>;
}

/**
 * Resolves the Home Assistant base URL from `settings.homeAssistant` (`url` takes precedence over `host`/`port`).
 */
export function resolveHomeAssistantUrl(ha?: HomeAssistantSettings): string | null {
  if (!ha) {
    return null;
  }
  if (typeof ha.url === 'string' && ha.url.trim() !== '') {
    return ha.url.trim().replace(/\/+$/, '');
  }
  if (typeof ha.host === 'string' && ha.host.trim() !== '') {
    const protocol = ha.protocol === 'https' ? 'https' : 'http';
    const port = ha.port ?? 8123;
    return `${protocol}://${ha.host.trim()}:${port}`;
  }
  return null;
}

function getHaConfig(): { baseUrl: string | null; token: string | null } {
  const ha = settings.homeAssistant;
  const baseUrl = resolveHomeAssistantUrl(ha);
  const token = ha?.token && ha.token.trim() !== '' ? ha.token.trim() : null;
  return { baseUrl, token };
}

export function mapRawState(raw: HaRawState): HaEntitySummary {
  const domain = raw.entity_id.split('.')[0] || '';
  const attrs: Record<string, unknown> = {};
  const sourceAttrs = raw.attributes || {};

  for (const key of EXPOSED_ATTRIBUTE_KEYS) {
    if (sourceAttrs[key] !== undefined) {
      attrs[key] = sourceAttrs[key];
    }
  }

  const friendlyName =
    typeof attrs.friendly_name === 'string' && attrs.friendly_name.trim() !== ''
      ? attrs.friendly_name
      : raw.entity_id;

  return {
    entity_id: raw.entity_id,
    domain,
    state: raw.state,
    friendly_name: friendlyName,
    attributes: attrs,
  };
}

function getAllowedDomainsSet(): Set<string> {
  return new Set(
    settings.homeAssistant?.domains && settings.homeAssistant.domains.length > 0
      ? settings.homeAssistant.domains
      : DEFAULT_HA_DOMAINS
  );
}

/**
 * Checks whether an entity ID passes the configured Home Assistant entity or domain filter.
 */
export function isEntityAllowed(entityId: string): boolean {
  const configuredEntities = settings.homeAssistant?.entities;
  if (Array.isArray(configuredEntities) && configuredEntities.length > 0) {
    return configuredEntities.includes(entityId);
  }
  const domain = entityId.split('.')[0] || '';
  return getAllowedDomainsSet().has(domain);
}

/**
 * Creates the Home Assistant Express router backed by the given (or default) WebSocket bridge.
 */
export function createHomeAssistantRouter(customBridge?: HaWebSocketBridge): {
  router: Router;
  bridge: HaWebSocketBridge;
} {
  const bridge =
    customBridge ??
    new HaWebSocketBridge({
      getConfig: getHaConfig,
      isEntityAllowed,
      mapState: mapRawState,
    });

  const router = Router();

  router.all('*', checkAuth(settings));

  router.get('/api/events', (req: Request, res: Response) => {
    const { baseUrl, token } = getHaConfig();
    if (!baseUrl || !token) {
      res.status(400).json({ status: 'error', error: 'Home Assistant is not configured' });
      return;
    }

    res.set({
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    });
    req.socket?.setTimeout(0);
    res.flushHeaders();

    const writeEvent = (eventName: string, payload: unknown): void => {
      if (!res.writableEnded) {
        res.write(`event: ${eventName}\ndata: ${JSON.stringify(payload)}\n\n`);
      }
    };

    if (!res.writableEnded) {
      res.write('retry: 3000\n\n');
    }
    writeEvent('ready', { connected: bridge.isConnected() });

    const unsubscribe = bridge.subscribe((evt) => {
      writeEvent(evt.type, evt);
    });

    const heartbeat = setInterval(() => {
      if (!res.writableEnded) {
        res.write(': keepalive\n\n');
      }
    }, 25000);
    heartbeat.unref?.();

    const cleanup = () => {
      clearInterval(heartbeat);
      unsubscribe();
    };

    req.on('close', cleanup);
  });

router.get('/api/info', (_req: Request, res: Response) => {
  const { baseUrl, token } = getHaConfig();
  const ha = settings.homeAssistant;
  const domains = ha?.domains && ha.domains.length > 0 ? ha.domains : DEFAULT_HA_DOMAINS;

  res.json({
    status: 'success',
    configured: Boolean(baseUrl && token),
    url: baseUrl,
    hasEntitiesFilter: Boolean(ha?.entities && ha.entities.length > 0),
    domains,
  });
});

  router.get('/api/states', async (req: Request, res: Response) => {
    const { baseUrl, token } = getHaConfig();
    if (!baseUrl || !token) {
      res.status(400).json({ status: 'error', error: 'Home Assistant is not configured' });
      return;
    }

    try {
      const rawStates = await fetchJson<HaRawState[]>(`${baseUrl}/api/states`, {
        headers: {
          Authorization: `Bearer ${token}`,
        },
      });

      const configuredEntities = settings.homeAssistant?.entities;
      const allowedDomains = getAllowedDomainsSet();

    const queryDomainsRaw = typeof req.query.domains === 'string' ? req.query.domains : '';
    const queryDomains = queryDomainsRaw.trim() !== ''
      ? new Set(queryDomainsRaw.split(',').map((d) => d.trim()).filter(Boolean))
      : null;

    let filtered: HaRawState[];
    if (Array.isArray(configuredEntities) && configuredEntities.length > 0) {
      const byId = new Map(rawStates.map((s) => [s.entity_id, s]));
      filtered = configuredEntities
        .map((id) => byId.get(id))
        .filter((item): item is HaRawState => Boolean(item));
    } else {
      filtered = rawStates.filter((s) => allowedDomains.has(s.entity_id.split('.')[0] || ''));
    }

    if (queryDomains) {
      filtered = filtered.filter((s) => queryDomains.has(s.entity_id.split('.')[0] || ''));
    }

    res.json({
      status: 'success',
      entities: filtered.map(mapRawState),
    });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    logger.error('Home Assistant state fetch failed:', msg);
    res.status(502).json({ status: 'error', error: 'Failed to fetch Home Assistant states' });
  }
});

router.post('/api/service/:domain/:service', async (req: Request, res: Response) => {
  const { baseUrl, token } = getHaConfig();
  if (!baseUrl || !token) {
    res.status(400).json({ status: 'error', error: 'Home Assistant is not configured' });
    return;
  }

  const domain = String(req.params.domain || '').toLowerCase();
  const service = String(req.params.service || '').toLowerCase();
  const allowedServices = ALLOWED_HA_SERVICES[domain];

  if (!allowedServices || !allowedServices.has(service)) {
    res.status(400).json({ status: 'error', error: 'Disallowed Home Assistant service' });
    return;
  }

  const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
  const entityId = typeof body.entity_id === 'string' ? body.entity_id.trim() : '';

  if (!entityId || !entityId.startsWith(`${domain}.`)) {
    res.status(400).json({ status: 'error', error: `entity_id must belong to domain "${domain}"` });
    return;
  }

  const configuredEntities = settings.homeAssistant?.entities;
  if (Array.isArray(configuredEntities) && configuredEntities.length > 0) {
    if (!configuredEntities.includes(entityId)) {
      res.status(403).json({ status: 'error', error: 'Entity is not in configured allowlist' });
      return;
    }
  }

  const servicePayload: Record<string, unknown> = { entity_id: entityId };
  for (const key of ALLOWED_SERVICE_DATA_KEYS) {
    if (body[key] !== undefined) {
      servicePayload[key] = body[key];
    }
  }

  try {
    const result = await fetchJson<HaRawState[]>(`${baseUrl}/api/services/${domain}/${service}`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(servicePayload),
    });

    res.json({
      status: 'success',
      domain,
      service,
      entity_id: entityId,
      states: Array.isArray(result) ? result.map(mapRawState) : [],
    });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    logger.error(`Home Assistant service ${domain}.${service} failed:`, msg);
    res.status(502).json({ status: 'error', error: 'Failed to call Home Assistant service' });
  }
  });

  return { router, bridge };
}

const defaultInstance = createHomeAssistantRouter();

/** Closes the default shared Home Assistant WebSocket bridge during shutdown. */
export function closeHomeAssistantBridge(): void {
  defaultInstance.bridge.close();
}

/** Express router proxying authenticated Home Assistant REST API requests (`/ha/api/*`). */
export default defaultInstance.router;
