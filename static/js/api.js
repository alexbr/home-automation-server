/**
 * Performs a fetch request and parses its JSON response, throwing an Error
 * with any server-supplied error message on non-2xx responses.
 *
 * @param {string} url
 * @param {RequestInit} [options]
 * @returns {Promise<any>}
 */
async function requestJson(url, options = {}) {
  const response = await fetch(url, {
    credentials: 'same-origin',
    ...options,
    headers: {
      Accept: 'application/json',
      ...(options.headers || {}),
    },
  });

  const text = await response.text();
  let data = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = text;
    }
  }

  if (!response.ok) {
    const errMsg =
      (data && typeof data === 'object' && (data.error || data.message))
      || (typeof data === 'string' && data)
      || `HTTP ${response.status}`;
    throw new Error(String(errMsg));
  }

  if (data && typeof data === 'object' && data.status === 'failure') {
    throw new Error(String(data.error || 'Request failed'));
  }

  return data;
}

/**
 * Creates per-system API clients configured from `/api/config`.
 * Each system hits its own dedicated backend endpoints (`/sonos`, `/amp`, `/hs100`).
 *
 * @param {any} config
 */
export function createApiClients(config) {
  const prefix = config.urlPrefix || '';
  const sonosBase = config.systems?.sonos?.basePath || `${prefix}/sonos`;
  const ampBase = config.systems?.amp?.basePath || `${prefix}/amp`;
  const hs100Base = config.systems?.hs100?.basePath || `${prefix}/hs100`;
  const haBase = config.systems?.homeAssistant?.basePath || `${prefix}/ha`;

  const enc = (value) => encodeURIComponent(String(value));

  const sonosCall = (room, action, ...params) => {
    const segments = [sonosBase];
    if (room) {
      segments.push(enc(room));
    }
    segments.push(enc(action));
    for (const p of params) {
      if (p !== undefined && p !== null && p !== '') {
        segments.push(enc(p));
      }
    }
    return requestJson(segments.join('/'));
  };

  return {
    sonos: {
      getZones: () => requestJson(`${sonosBase}/zones`),
      getFavorites: () => requestJson(`${sonosBase}/favorites/detailed`),
      getPlaylists: () => requestJson(`${sonosBase}/playlists/detailed`),
      getPresets: () => requestJson(`${sonosBase}/preset`),
      play: (room) => sonosCall(room, 'play'),
      pause: (room) => sonosCall(room, 'pause'),
      playPause: (room) => sonosCall(room, 'playpause'),
      next: (room) => sonosCall(room, 'next'),
      previous: (room) => sonosCall(room, 'previous'),
      setVolume: (room, val) => sonosCall(room, 'volume', val),
      toggleMute: (room) => sonosCall(room, 'togglemute'),
      setShuffle: (room, on) => sonosCall(room, 'shuffle', on ? 'on' : 'off'),
      setRepeat: (room, on) => sonosCall(room, 'repeat', on ? 'on' : 'off'),
      playFavorite: (room, title) => sonosCall(room, 'favorite', title),
      playPlaylist: (room, title) => sonosCall(room, 'playlist', title),
      applyPreset: (name) => sonosCall(null, 'preset', name),
      musicSearch: (room, service, type, query) => sonosCall(room, 'musicsearch', service, type, query),
      joinRoom: (room, targetRoom) => sonosCall(room, 'join', targetRoom),
      isolateRoom: (room) => sonosCall(room, 'isolate'),
      pauseAll: () => sonosCall(null, 'pauseall'),
      resumeAll: () => sonosCall(null, 'resumeall'),
      artUrl: (room, rawUri) => {
        if (!rawUri || typeof rawUri !== 'string') {
          return '';
        }
        if (rawUri.startsWith('/getaa') || rawUri.startsWith('/img')) {
          const qs = new URLSearchParams({ path: rawUri });
          if (room) {
            qs.set('room', room);
          }
          return `${sonosBase}/art?${qs.toString()}`;
        }
        if (rawUri.startsWith('http://') || rawUri.startsWith('https://')) {
          try {
            const parsed = new URL(rawUri);
            if (parsed.pathname.startsWith('/getaa') || parsed.pathname.startsWith('/img')) {
              const qs = new URLSearchParams({ path: `${parsed.pathname}${parsed.search}` });
              if (room) {
                qs.set('room', room);
              }
              return `${sonosBase}/art?${qs.toString()}`;
            }
          } catch {
            return '';
          }
          return rawUri;
        }
        return '';
      },
    },

    amp: {
      getInfo: () => requestJson(`${ampBase}/api/info`),
      sendCommand: (cmd, options = {}) =>
        requestJson(`${ampBase}/api/command/${enc(cmd)}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(options),
        }),
    },

    hs100: {
      getInfo: () => requestJson(`${hs100Base}/info`),
      setState: (plugName, on) =>
        requestJson(`${hs100Base}/${enc(plugName)}/${on ? 'on' : 'off'}`),
    },

    ha: {
      getInfo: () => requestJson(`${haBase}/api/info`),
      getStates: (domains) =>
        requestJson(
          domains && domains.length > 0
            ? `${haBase}/api/states?domains=${enc(domains.join(','))}`
            : `${haBase}/api/states`
        ),
      callService: (domain, service, payload) =>
        requestJson(`${haBase}/api/service/${enc(domain)}/${enc(service)}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload || {}),
        }),
    },

    dashboard: {
      getConfig: () => requestJson(`${prefix}/api/config`),
      getDeviceSettings: (deviceId) =>
        requestJson(`${prefix}/api/device-settings${deviceId ? `?device=${enc(deviceId)}` : ''}`),
      saveDeviceSettings: (prefs, deviceId) =>
        requestJson(`${prefix}/api/device-settings${deviceId ? `?device=${enc(deviceId)}` : ''}`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(prefs || {}),
        }),
      resetDeviceSettings: (deviceId) =>
        requestJson(`${prefix}/api/device-settings${deviceId ? `?device=${enc(deviceId)}` : ''}`, {
          method: 'DELETE',
        }),
    },
  };
}
