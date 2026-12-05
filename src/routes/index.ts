import crypto from 'node:crypto';
import { Request, Response, Router } from 'express';
import settings from '../settings.js';
import { checkAuth } from '../lib/basic-auth.js';
import {
  DashboardSettingsHelper,
  DeviceDashboardPrefs,
  isValidDeviceId,
} from '../lib/dashboard-settings-helper.js';
import logger from '../lib/logger.js';
import { DashboardWidgetPref } from '../types/index.js';
import { resolveHomeAssistantUrl } from './home-assistant.js';

const DEVICE_COOKIE_NAME = 'has_device_id';
const DEVICE_COOKIE_MAX_AGE_MS = 10 * 365 * 24 * 60 * 60 * 1000;
const WIDGET_ID_REGEX = /^[a-zA-Z0-9_-]{1,64}$/;

/**
 * Builds the dashboard configuration payload describing enabled systems,
 * their separate API base paths, and default widget layout/links.
 */
export function buildDashboardConfig() {
  const urlPrefix = settings.urlPrefix || '';
  const haUrl = resolveHomeAssistantUrl(settings.homeAssistant);
  const haConfigured = Boolean(haUrl && settings.homeAssistant?.token);

  const defaultLinks = [
    { label: 'Plex', url: 'https://plex.alexbr.com', external: true },
    ...(haUrl ? [{ label: 'Home Assistant', url: haUrl, external: true }] : []),
    { label: 'Sonos API Docs', url: `${urlPrefix}/sonos/`, external: false },
    { label: 'Amplifier (Legacy)', url: `${urlPrefix}/amp/`, external: false },
    { label: 'HS100 (Legacy)', url: `${urlPrefix}/hs100/`, external: false },
  ];

  return {
    title: settings.dashboard?.title || "Alex's Home Automation",
    urlPrefix,
    systems: {
      sonos: {
        basePath: `${urlPrefix}/sonos`,
        defaultRoom: settings.defaultRoom || null,
        validServices: settings.validServices || ['spotify', 'apple', 'library'],
      },
      amp: {
        basePath: `${urlPrefix}/amp`,
        configured: Boolean(settings.ampControl && settings.ampControl.length > 0),
        amps: settings.ampControl || [],
      },
      hs100: {
        basePath: `${urlPrefix}/hs100`,
        enabled: true,
      },
      homeAssistant: {
        basePath: `${urlPrefix}/ha`,
        configured: haConfigured,
        url: haUrl,
      },
    },
    dashboard: {
      widgets: settings.dashboard?.widgets ?? [
        { id: 'sonos-player', enabled: true, wide: true },
        { id: 'sonos-library', enabled: true, wide: true },
        { id: 'ha-favorites', enabled: haConfigured, wide: false },
        { id: 'ha-controls', enabled: haConfigured, wide: false },
        { id: 'ha-scenes', enabled: haConfigured, wide: false },
        { id: 'ha-climate', enabled: haConfigured, wide: false },
        { id: 'amp', enabled: true, wide: false },
        { id: 'hs100', enabled: true, wide: false },
        { id: 'links', enabled: true, wide: false },
      ],
      links: settings.dashboard?.links ?? defaultLinks,
      pinnedFavorites: settings.dashboard?.pinnedFavorites ?? [
        'Jazz',
        'Classical',
        'BassDrive',
        'Groove Salad',
        'Sludge Metal',
        'Star Lord',
        'White Noise',
      ],
    },
  };
}

function setDeviceCookie(res: Response, deviceId: string): void {
  res.cookie(DEVICE_COOKIE_NAME, deviceId, {
    maxAge: DEVICE_COOKIE_MAX_AGE_MS,
    httpOnly: false,
    sameSite: 'lax',
    path: '/',
  });
}

function resolveDeviceId(
  req: Request,
  res: Response,
  options: { allowInvalidFallback?: boolean; allowBodyDeviceId?: boolean } = {}
): { deviceId: string | null; error?: string } {
  const { allowInvalidFallback = false, allowBodyDeviceId = false } = options;

  const rawQueryDevice = req.query?.device;
  if (rawQueryDevice !== undefined) {
    const trimmed = typeof rawQueryDevice === 'string' ? rawQueryDevice.trim() : '';
    if (isValidDeviceId(trimmed)) {
      setDeviceCookie(res, trimmed);
      return { deviceId: trimmed };
    }
    if (!allowInvalidFallback) {
      return { deviceId: null, error: 'Invalid device query parameter' };
    }
  }

  if (
    allowBodyDeviceId &&
    req.body &&
    typeof req.body === 'object' &&
    'deviceId' in req.body &&
    (req.body as { deviceId?: unknown }).deviceId !== undefined
  ) {
    const rawBodyId = (req.body as { deviceId?: unknown }).deviceId;
    const trimmed = typeof rawBodyId === 'string' ? rawBodyId.trim() : '';
    if (isValidDeviceId(trimmed)) {
      setDeviceCookie(res, trimmed);
      return { deviceId: trimmed };
    }
    return { deviceId: null, error: 'Invalid deviceId in request body' };
  }

  const cookies = req.cookies as Record<string, unknown> | undefined;
  const cookieId = cookies?.[DEVICE_COOKIE_NAME];
  if (isValidDeviceId(cookieId)) {
    return { deviceId: cookieId };
  }

  const generatedId = crypto.randomUUID();
  setDeviceCookie(res, generatedId);
  return { deviceId: generatedId };
}

function sanitizeWidgets(raw: unknown): DashboardWidgetPref[] | undefined {
  if (!Array.isArray(raw)) {
    return undefined;
  }
  const seen = new Set<string>();
  const result: DashboardWidgetPref[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') {
      continue;
    }
    const rec = item as Record<string, unknown>;
    if (typeof rec.id !== 'string' || !WIDGET_ID_REGEX.test(rec.id) || seen.has(rec.id)) {
      continue;
    }
    seen.add(rec.id);
    result.push({
      id: rec.id,
      enabled: rec.enabled !== false,
      wide: Boolean(rec.wide),
    });
  }
  return result;
}

/**
 * Creates the Express router serving the authenticated touch dashboard (`/`)
 * and per-device settings endpoints (`/api/config`, `/api/device-settings`).
 */
export function createIndexRouter(dashboardSettings?: DashboardSettingsHelper): Router {
  const router = Router();
  const settingsStore = dashboardSettings ?? null;

  router.all(['/', '/api/*'], checkAuth(settings));

  /* GET dashboard config JSON. */
  router.get('/api/config', (_req, res) => {
    res.json(buildDashboardConfig());
  });

  /* GET per-device UI settings. */
  router.get('/api/device-settings', async (req, res) => {
    const { deviceId, error } = resolveDeviceId(req, res);
    if (!deviceId || error) {
      res.status(400).json({ error: error || 'Invalid device identifier' });
      return;
    }

    if (!settingsStore || !settingsStore.isAvailable()) {
      res.json({ deviceId, storage: 'local', prefs: null });
      return;
    }

    try {
      const prefs = await settingsStore.getDevicePrefs(deviceId);
      res.json({ deviceId, storage: 'mysql', prefs });
    } catch (err) {
      logger.error('Failed to load device settings from MySQL', { deviceId, err });
      res.status(500).json({ error: 'Failed to load device settings' });
    }
  });

  /* PUT per-device UI settings. */
  router.put('/api/device-settings', async (req, res) => {
    const { deviceId, error } = resolveDeviceId(req, res, { allowBodyDeviceId: true });
    if (!deviceId || error) {
      res.status(400).json({ error: error || 'Invalid device identifier' });
      return;
    }

    if (!req.body || typeof req.body !== 'object' || Array.isArray(req.body)) {
      res.status(400).json({ error: 'Request body must be a JSON object' });
      return;
    }

    const body = req.body as Record<string, unknown>;
    if (body.widgets !== undefined && !Array.isArray(body.widgets)) {
      res.status(400).json({ error: 'widgets must be an array' });
      return;
    }
    if (body.selectedRoom !== undefined && typeof body.selectedRoom !== 'string') {
      res.status(400).json({ error: 'selectedRoom must be a string' });
      return;
    }
    if (body.deviceName !== undefined && typeof body.deviceName !== 'string') {
      res.status(400).json({ error: 'deviceName must be a string' });
      return;
    }
    if (body.haPinnedEntities !== undefined && !Array.isArray(body.haPinnedEntities)) {
      res.status(400).json({ error: 'haPinnedEntities must be an array' });
      return;
    }
    if (body.haControlOrder !== undefined && !Array.isArray(body.haControlOrder)) {
      res.status(400).json({ error: 'haControlOrder must be an array' });
      return;
    }
    if (body.sonosFavoriteOrder !== undefined && !Array.isArray(body.sonosFavoriteOrder)) {
      res.status(400).json({ error: 'sonosFavoriteOrder must be an array' });
      return;
    }
    if (body.haHiddenSensors !== undefined && !Array.isArray(body.haHiddenSensors)) {
      res.status(400).json({ error: 'haHiddenSensors must be an array' });
      return;
    }
    if (body.haSensorOrder !== undefined && !Array.isArray(body.haSensorOrder)) {
      res.status(400).json({ error: 'haSensorOrder must be an array' });
      return;
    }

    if (!settingsStore || !settingsStore.isAvailable()) {
      res.status(503).json({
        error: 'MySQL device settings storage is not configured',
        deviceId,
        storage: 'local',
      });
      return;
    }

    const prefs: DeviceDashboardPrefs = {
      widgets: sanitizeWidgets(body.widgets),
      selectedRoom: typeof body.selectedRoom === 'string' ? body.selectedRoom : undefined,
      deviceName: typeof body.deviceName === 'string' ? body.deviceName : undefined,
      haPinnedEntities: Array.isArray(body.haPinnedEntities)
        ? body.haPinnedEntities.filter((v): v is string => typeof v === 'string')
        : undefined,
      haControlOrder: Array.isArray(body.haControlOrder)
        ? body.haControlOrder.filter((v): v is string => typeof v === 'string')
        : undefined,
      sonosFavoriteOrder: Array.isArray(body.sonosFavoriteOrder)
        ? body.sonosFavoriteOrder.filter((v): v is string => typeof v === 'string')
        : undefined,
      haHiddenSensors: Array.isArray(body.haHiddenSensors)
        ? body.haHiddenSensors.filter((v): v is string => typeof v === 'string')
        : undefined,
      haSensorOrder: Array.isArray(body.haSensorOrder)
        ? body.haSensorOrder.filter((v): v is string => typeof v === 'string')
        : undefined,
    };

    try {
      const saved = await settingsStore.saveDevicePrefs(deviceId, prefs);
      res.json({ ok: true, deviceId, storage: 'mysql', prefs: saved });
    } catch (err) {
      logger.error('Failed to save device settings to MySQL', { deviceId, err });
      res.status(500).json({ error: 'Failed to save device settings' });
    }
  });

  /* DELETE per-device UI settings. */
  router.delete('/api/device-settings', async (req, res) => {
    const { deviceId, error } = resolveDeviceId(req, res, { allowBodyDeviceId: true });
    if (!deviceId || error) {
      res.status(400).json({ error: error || 'Invalid device identifier' });
      return;
    }

    if (!settingsStore || !settingsStore.isAvailable()) {
      res.json({ ok: true, deviceId, storage: 'local', deleted: false });
      return;
    }

    try {
      const deleted = await settingsStore.deleteDevicePrefs(deviceId);
      res.json({ ok: true, deviceId, storage: 'mysql', deleted });
    } catch (err) {
      logger.error('Failed to delete device settings from MySQL', { deviceId, err });
      res.status(500).json({ error: 'Failed to delete device settings' });
    }
  });

  /* GET home page. */
  router.get('/', async (req, res) => {
    const baseConfig = buildDashboardConfig();
    const { deviceId } = resolveDeviceId(req, res, { allowInvalidFallback: true });
    const hasMysql = Boolean(settingsStore && settingsStore.isAvailable());

    let prefs: DeviceDashboardPrefs | null = null;
    if (hasMysql && settingsStore && deviceId) {
      try {
        prefs = await settingsStore.getDevicePrefs(deviceId);
      } catch (err) {
        logger.error('Failed to load initial device settings from MySQL', { deviceId, err });
        prefs = null;
      }
    }

    const dashboardConfig = {
      ...baseConfig,
      device: {
        id: deviceId,
        storage: hasMysql ? 'mysql' : 'local',
        prefs,
      },
    };

    res.render('index', {
      urlPrefix: settings.urlPrefix,
      title: dashboardConfig.title,
      dashboardConfig,
    });
  });

  return router;
}

/** Express router serving the authenticated touch dashboard (`/`) and config endpoint (`/api/config`). */
export default createIndexRouter();
