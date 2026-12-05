import { Router } from 'express';
import settings from '../settings.js';
import { checkAuth } from '../lib/basic-auth.js';
import { resolveHomeAssistantUrl } from './home-assistant.js';

const router = Router();

router.all(['/', '/api/*'], checkAuth(settings));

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

/* GET dashboard config JSON. */
router.get('/api/config', (_req, res) => {
  res.json(buildDashboardConfig());
});

/* GET home page. */
router.get('/', (_req, res) => {
  const dashboardConfig = buildDashboardConfig();
  res.render('index', {
    urlPrefix: settings.urlPrefix,
    title: dashboardConfig.title,
    dashboardConfig,
  });
});

/** Express router serving the authenticated touch dashboard (`/`) and config endpoint (`/api/config`). */
export default router;
