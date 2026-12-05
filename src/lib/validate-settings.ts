import type { Settings } from '../types/index.js';

/**
 * Validates loaded runtime settings and returns human-readable warning messages
 * for invalid, incomplete, or deprecated configuration entries.
 */
export function validateSettings(settings: Settings): string[] {
  const warnings: string[] = [];

  const numericPort = Number(settings.port);
  if (Number.isNaN(numericPort) || numericPort < 0 || numericPort > 65535) {
    warnings.push(`Invalid port value: ${String(settings.port)}`);
  }

  if (settings.https) {
    const hasPfx = Boolean(settings.https.pfx);
    const hasKeyCert = Boolean(settings.https.key && settings.https.cert);
    if (!hasPfx && !hasKeyCert) {
      warnings.push('settings.https is configured but missing either pfx or key+cert');
    }
  }

  if (settings.autoSaveRoom !== undefined && settings.autoSaveRoomAndService === undefined) {
    warnings.push('settings.autoSaveRoom is deprecated; prefer settings.autoSaveRoomAndService');
  }

  if (settings.validServices?.includes('spotify')) {
    if (!settings.spotify?.clientId || !settings.spotify?.clientSecret) {
      warnings.push('spotify is in validServices but settings.spotify.clientId/clientSecret are missing');
    }
  }

  if (settings.alexaVerifySignature === false) {
    warnings.push('Alexa request signature verification is DISABLED (alexaVerifySignature=false)');
  }

  if (settings.ampControl) {
    if (!Array.isArray(settings.ampControl)) {
      warnings.push('settings.ampControl should be an array of { host, room } objects');
    } else {
      settings.ampControl.forEach((entry, idx) => {
        if (!entry?.host || !entry?.room) {
          warnings.push(`settings.ampControl[${idx}] is missing required host or room`);
        }
      });
    }
  }

  if (settings.homeAssistant) {
    const hasUrl = typeof settings.homeAssistant.url === 'string' && settings.homeAssistant.url.trim() !== '';
    const hasHost = typeof settings.homeAssistant.host === 'string' && settings.homeAssistant.host.trim() !== '';
    if (!hasUrl && !hasHost) {
      warnings.push('settings.homeAssistant is configured but missing url or host');
    }
    if (!settings.homeAssistant.token || settings.homeAssistant.token.trim() === '') {
      warnings.push('settings.homeAssistant is configured but missing access token');
    }
  }

  return warnings;
}
