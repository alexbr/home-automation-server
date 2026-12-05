import { createApiClients } from './api.js';
import { enableDragReorder, reorderIdList } from './drag-reorder.js';
import { sonosPlayerWidget } from './widgets/sonos-player.js';
import { sonosLibraryWidget } from './widgets/sonos-library.js';
import { haFavoritesWidget } from './widgets/ha-favorites.js';
import { haControlsWidget } from './widgets/ha-controls.js';
import { haScenesWidget } from './widgets/ha-scenes.js';
import { haClimateWidget } from './widgets/ha-climate.js';
import { ampWidget } from './widgets/amp.js';
import { hs100Widget } from './widgets/hs100.js';
import { linksWidget } from './widgets/links.js';

const LAYOUT_STORAGE_KEY = 'home-automation-dashboard-layout-v1';
const ROOM_STORAGE_KEY = 'home-automation-selected-room-v1';
const HA_PINNED_STORAGE_KEY = 'home-automation-ha-pinned-v1';
const HA_CONTROL_ORDER_STORAGE_KEY = 'home-automation-ha-order-v1';
const SONOS_FAV_ORDER_STORAGE_KEY = 'home-automation-sonos-fav-order-v1';
const HA_HIDDEN_SENSORS_STORAGE_KEY = 'home-automation-ha-hidden-sensors-v1';
const HA_SENSOR_ORDER_STORAGE_KEY = 'home-automation-ha-sensor-order-v1';

function loadSavedStringList(prefsValue, storageKey) {
  if (Array.isArray(prefsValue)) {
    return [...prefsValue];
  }
  try {
    const raw = localStorage.getItem(storageKey);
    const parsed = raw ? JSON.parse(raw) : null;
    return Array.isArray(parsed) ? parsed.filter((v) => typeof v === 'string') : [];
  } catch {
    return [];
  }
}

function saveLocalStringList(storageKey, list) {
  try {
    localStorage.setItem(storageKey, JSON.stringify(list));
  } catch {
    // Ignore storage errors
  }
}

/**
 * Modular widget registry. Future integrations (such as Home Assistant)
 * register additional widget descriptors here without altering existing system APIs.
 */
const WIDGET_REGISTRY = [
  sonosPlayerWidget,
  sonosLibraryWidget,
  haFavoritesWidget,
  haControlsWidget,
  haScenesWidget,
  haClimateWidget,
  ampWidget,
  hs100Widget,
  linksWidget,
];

function loadInlineConfig() {
  const el = document.getElementById('dashboard-config');
  if (!el || !el.textContent) {
    return {
      title: "Alex's Home Automation",
      urlPrefix: '',
      systems: {},
      dashboard: { widgets: [], links: [] },
    };
  }
  try {
    return JSON.parse(el.textContent);
  } catch {
    return {
      title: "Alex's Home Automation",
      urlPrefix: '',
      systems: {},
      dashboard: { widgets: [], links: [] },
    };
  }
}

function getDefaultLayout(serverWidgets) {
  const prefMap = new Map((serverWidgets || []).map((w) => [w.id, w]));
  const ordered = [];

  for (const w of serverWidgets || []) {
    if (WIDGET_REGISTRY.some((reg) => reg.id === w.id)) {
      ordered.push({
        id: w.id,
        enabled: w.enabled !== false,
        wide: w.wide !== undefined ? Boolean(w.wide) : (w.id === 'sonos-player' || w.id === 'sonos-library'),
      });
    }
  }

  for (const reg of WIDGET_REGISTRY) {
    if (!ordered.some((o) => o.id === reg.id)) {
      const pref = prefMap.get(reg.id);
      ordered.push({
        id: reg.id,
        enabled: pref ? pref.enabled !== false : true,
        wide: pref?.wide !== undefined ? Boolean(pref.wide) : (reg.id === 'sonos-player' || reg.id === 'sonos-library'),
      });
    }
  }

  return ordered;
}

function mergeSavedWidgets(saved, serverWidgets) {
  const defaults = getDefaultLayout(serverWidgets);
  if (!Array.isArray(saved)) {
    return defaults;
  }

  const merged = [];
  for (const item of saved) {
    if (item && typeof item.id === 'string' && WIDGET_REGISTRY.some((r) => r.id === item.id)) {
      merged.push({
        id: item.id,
        enabled: item.enabled !== false,
        wide: Boolean(item.wide),
      });
    }
  }
  for (const def of defaults) {
    if (!merged.some((m) => m.id === def.id)) {
      merged.push(def);
    }
  }
  return merged;
}

function loadLayout(config) {
  const serverWidgets = config.dashboard?.widgets;
  const serverSavedWidgets = config.device?.prefs?.widgets;
  if (Array.isArray(serverSavedWidgets) && serverSavedWidgets.length > 0) {
    return mergeSavedWidgets(serverSavedWidgets, serverWidgets);
  }
  const defaults = getDefaultLayout(serverWidgets);
  try {
    const raw = localStorage.getItem(LAYOUT_STORAGE_KEY);
    if (!raw) {
      return defaults;
    }
    return mergeSavedWidgets(JSON.parse(raw), serverWidgets);
  } catch {
    return defaults;
  }
}

function saveLocalLayout(layout) {
  try {
    localStorage.setItem(LAYOUT_STORAGE_KEY, JSON.stringify(layout));
  } catch {
    // Ignore storage quota errors
  }
}

function initDashboard() {
  const config = loadInlineConfig();
  const api = createApiClients(config);
  const events = new EventTarget();
  const widgetMap = new Map(WIDGET_REGISTRY.map((w) => [w.id, w]));

  const gridEl = document.getElementById('dashboard-grid');
  const statusDot = document.getElementById('status-dot');
  const toastContainer = document.getElementById('toast-container');
  const customizePanel = document.getElementById('customize-panel');
  const customizeList = document.getElementById('customize-list');
  const btnCustomize = document.getElementById('btn-customize');
  const btnCloseCustomize = document.getElementById('btn-close-customize');
  const btnResetLayout = document.getElementById('btn-reset-layout');
  const btnPauseAll = document.getElementById('btn-pause-all');
  const btnResumeAll = document.getElementById('btn-resume-all');
  const btnRefreshAll = document.getElementById('btn-refresh-all');
  const deviceStorageBadge = document.getElementById('device-storage-badge');
  const deviceIdDisplay = document.getElementById('device-id-display');
  const deviceNameInput = document.getElementById('device-name-input');
  const btnSaveDeviceName = document.getElementById('btn-save-device-name');

  const deviceInfo = config.device || { id: null, storage: 'local', prefs: null };
  const isMysqlStorage = deviceInfo.storage === 'mysql' && Boolean(deviceInfo.id);

  let layout = loadLayout(config);
  let selectedRoom = null;
  try {
    selectedRoom =
      deviceInfo.prefs?.selectedRoom ||
      localStorage.getItem(ROOM_STORAGE_KEY) ||
      config.systems?.sonos?.defaultRoom ||
      null;
  } catch {
    selectedRoom =
      deviceInfo.prefs?.selectedRoom || config.systems?.sonos?.defaultRoom || null;
  }
  let deviceName =
    typeof deviceInfo.prefs?.deviceName === 'string' ? deviceInfo.prefs.deviceName : '';
  let haPinnedEntities = loadSavedStringList(
    deviceInfo.prefs?.haPinnedEntities,
    HA_PINNED_STORAGE_KEY
  );
  let haControlOrder = loadSavedStringList(
    deviceInfo.prefs?.haControlOrder,
    HA_CONTROL_ORDER_STORAGE_KEY
  );
  let sonosFavoriteOrder = loadSavedStringList(
    deviceInfo.prefs?.sonosFavoriteOrder,
    SONOS_FAV_ORDER_STORAGE_KEY
  );
  let haHiddenSensors = loadSavedStringList(
    deviceInfo.prefs?.haHiddenSensors,
    HA_HIDDEN_SENSORS_STORAGE_KEY
  );
  let haSensorOrder = loadSavedStringList(
    deviceInfo.prefs?.haSensorOrder,
    HA_SENSOR_ORDER_STORAGE_KEY
  );
  let persistTimer = null;

  if (deviceStorageBadge) {
    deviceStorageBadge.textContent = isMysqlStorage ? 'MySQL Synced' : 'Local Browser';
    deviceStorageBadge.classList.toggle('is-mysql', isMysqlStorage);
  }
  if (deviceIdDisplay) {
    deviceIdDisplay.textContent = deviceInfo.id || 'browser-local';
  }
  if (deviceNameInput) {
    deviceNameInput.value = deviceName;
    deviceNameInput.disabled = !isMysqlStorage;
  }
  if (btnSaveDeviceName) {
    btnSaveDeviceName.disabled = !isMysqlStorage;
  }

  async function flushDeviceSettings() {
    if (persistTimer) {
      clearTimeout(persistTimer);
      persistTimer = null;
    }
    if (!isMysqlStorage) {
      return false;
    }
    await api.dashboard.saveDeviceSettings(
      {
        widgets: layout,
        selectedRoom: selectedRoom || undefined,
        deviceName,
        haPinnedEntities,
        haControlOrder,
        sonosFavoriteOrder,
        haHiddenSensors,
        haSensorOrder,
      },
      deviceInfo.id
    );
    return true;
  }

  function scheduleDeviceSettingsSave() {
    if (!isMysqlStorage) {
      return;
    }
    if (persistTimer) {
      clearTimeout(persistTimer);
    }
    persistTimer = setTimeout(() => {
      persistTimer = null;
      flushDeviceSettings().catch((err) => {
        notify(`Could not save device settings: ${err.message}`, 'error');
      });
    }, 250);
  }

  function saveLayout(nextLayout) {
    saveLocalLayout(nextLayout);
    scheduleDeviceSettingsSave();
  }

  const mountedInstances = new Map();

  function notify(message, type = 'info') {
    if (!toastContainer) {
      return;
    }
    const toast = document.createElement('div');
    toast.className = `toast is-${type}`;
    toast.textContent = message;
    toastContainer.appendChild(toast);
    setTimeout(() => {
      toast.remove();
    }, 2800);
  }

  function setServerStatus(ok) {
    if (statusDot) {
      statusDot.classList.toggle('is-error', !ok);
      statusDot.title = ok ? 'Connected' : 'Connection error';
    }
  }

  function getSelectedRoom() {
    return selectedRoom;
  }

  function setSelectedRoom(room) {
    if (!room || room === selectedRoom) {
      return;
    }
    selectedRoom = room;
    try {
      localStorage.setItem(ROOM_STORAGE_KEY, room);
    } catch {
      // Ignore storage errors
    }
    scheduleDeviceSettingsSave();
    events.dispatchEvent(new CustomEvent('room-changed', { detail: { room } }));
  }

  function getPinnedHaEntities() {
    return [...haPinnedEntities];
  }

  function togglePinnedHaEntity(entityId) {
    if (typeof entityId !== 'string' || !entityId) {
      return false;
    }
    const idx = haPinnedEntities.indexOf(entityId);
    const nowPinned = idx === -1;
    if (nowPinned) {
      haPinnedEntities.push(entityId);
    } else {
      haPinnedEntities.splice(idx, 1);
    }
    try {
      localStorage.setItem(HA_PINNED_STORAGE_KEY, JSON.stringify(haPinnedEntities));
    } catch {
      // Ignore storage errors
    }
    scheduleDeviceSettingsSave();
    events.dispatchEvent(new CustomEvent('ha-pins-changed', { detail: { entityId, pinned: nowPinned } }));
    return nowPinned;
  }

  function movePinnedHaEntity(entityId, delta) {
    const idx = haPinnedEntities.indexOf(entityId);
    const nextIdx = idx + delta;
    if (idx === -1 || nextIdx < 0 || nextIdx >= haPinnedEntities.length) {
      return false;
    }
    const target = haPinnedEntities[nextIdx];
    haPinnedEntities[nextIdx] = haPinnedEntities[idx];
    haPinnedEntities[idx] = target;
    saveLocalStringList(HA_PINNED_STORAGE_KEY, haPinnedEntities);
    scheduleDeviceSettingsSave();
    events.dispatchEvent(new CustomEvent('ha-pins-changed', { detail: { entityId } }));
    return true;
  }

  function reorderPinnedHaEntity(fromId, toId, placeAfter) {
    const updated = reorderIdList(haPinnedEntities, haPinnedEntities, fromId, toId, placeAfter);
    haPinnedEntities = updated;
    saveLocalStringList(HA_PINNED_STORAGE_KEY, haPinnedEntities);
    scheduleDeviceSettingsSave();
    events.dispatchEvent(new CustomEvent('ha-pins-changed'));
  }

  function getHaControlOrder() {
    return [...haControlOrder];
  }

  function reorderHaControl(fromId, toId, placeAfter, visibleIds) {
    haControlOrder = reorderIdList(haControlOrder, visibleIds, fromId, toId, placeAfter);
    saveLocalStringList(HA_CONTROL_ORDER_STORAGE_KEY, haControlOrder);
    scheduleDeviceSettingsSave();
    events.dispatchEvent(new CustomEvent('ha-order-changed'));
  }

  function getSonosFavoriteOrder() {
    return [...sonosFavoriteOrder];
  }

  function reorderSonosFavorite(fromTitle, toTitle, placeAfter, visibleTitles) {
    sonosFavoriteOrder = reorderIdList(
      sonosFavoriteOrder,
      visibleTitles,
      fromTitle,
      toTitle,
      placeAfter
    );
    saveLocalStringList(SONOS_FAV_ORDER_STORAGE_KEY, sonosFavoriteOrder);
    scheduleDeviceSettingsSave();
    events.dispatchEvent(new CustomEvent('sonos-order-changed'));
  }

  function getHiddenHaSensors() {
    return [...haHiddenSensors];
  }

  function toggleHiddenHaSensor(entityId) {
    if (typeof entityId !== 'string' || !entityId) {
      return false;
    }
    const idx = haHiddenSensors.indexOf(entityId);
    const nowHidden = idx === -1;
    if (nowHidden) {
      haHiddenSensors.push(entityId);
    } else {
      haHiddenSensors.splice(idx, 1);
    }
    saveLocalStringList(HA_HIDDEN_SENSORS_STORAGE_KEY, haHiddenSensors);
    scheduleDeviceSettingsSave();
    events.dispatchEvent(new CustomEvent('ha-sensors-changed', { detail: { entityId, hidden: nowHidden } }));
    return nowHidden;
  }

  function showAllHaSensors() {
    if (haHiddenSensors.length === 0) {
      return;
    }
    haHiddenSensors = [];
    saveLocalStringList(HA_HIDDEN_SENSORS_STORAGE_KEY, haHiddenSensors);
    scheduleDeviceSettingsSave();
    events.dispatchEvent(new CustomEvent('ha-sensors-changed'));
  }

  function getHaSensorOrder() {
    return [...haSensorOrder];
  }

  function reorderHaSensor(fromId, toId, placeAfter, visibleIds) {
    haSensorOrder = reorderIdList(haSensorOrder, visibleIds, fromId, toId, placeAfter);
    saveLocalStringList(HA_SENSOR_ORDER_STORAGE_KEY, haSensorOrder);
    scheduleDeviceSettingsSave();
    events.dispatchEvent(new CustomEvent('ha-sensors-changed'));
  }

  const HA_WIDGET_IDS = ['ha-favorites', 'ha-controls', 'ha-scenes', 'ha-climate'];
  let haInFlight = null;
  let haNotifiedOffline = false;
  let haLastSignature = '';
  let haLastPollAt = 0;
  let haEventSource = null;
  const haReconcileTimers = new Map();

  function cloneEntity(entity) {
    return {
      ...entity,
      attributes: entity.attributes ? { ...entity.attributes } : {},
    };
  }

  function clearHaReconcileTimer(entityId) {
    const timer = haReconcileTimers.get(entityId);
    if (timer) {
      clearTimeout(timer);
      haReconcileTimers.delete(entityId);
    }
  }

  const haStore = {
    entities: [],
    loaded: false,
    error: null,
    liveConnected: false,
    configured: Boolean(config.systems?.homeAssistant?.configured),
    applyEntityUpdate(entity) {
      if (!entity || typeof entity.entity_id !== 'string') {
        return false;
      }
      clearHaReconcileTimer(entity.entity_id);
      const nextList = [...haStore.entities];
      const idx = nextList.findIndex((e) => e.entity_id === entity.entity_id);
      if (idx !== -1) {
        if (JSON.stringify(nextList[idx]) === JSON.stringify(entity) && haStore.loaded) {
          return false;
        }
        nextList[idx] = entity;
      } else {
        nextList.push(entity);
      }
      haStore.entities = nextList;
      haStore.loaded = true;
      haStore.error = null;
      haLastSignature = JSON.stringify(nextList);
      events.dispatchEvent(new CustomEvent('ha-updated'));
      return true;
    },
    removeEntity(entityId) {
      if (!entityId) {
        return false;
      }
      clearHaReconcileTimer(entityId);
      const nextList = haStore.entities.filter((e) => e.entity_id !== entityId);
      if (nextList.length === haStore.entities.length) {
        return false;
      }
      haStore.entities = nextList;
      haLastSignature = JSON.stringify(nextList);
      events.dispatchEvent(new CustomEvent('ha-updated'));
      return true;
    },
    applyStates(states, skipIfUnchangedId, previousState) {
      if (!Array.isArray(states) || states.length === 0) {
        return false;
      }
      let changed = false;
      const nextList = [...haStore.entities];
      for (const st of states) {
        if (!st || typeof st.entity_id !== 'string') {
          continue;
        }
        if (skipIfUnchangedId && st.entity_id === skipIfUnchangedId && st.state === previousState) {
          continue;
        }
        clearHaReconcileTimer(st.entity_id);
        const idx = nextList.findIndex((e) => e.entity_id === st.entity_id);
        if (idx !== -1) {
          if (JSON.stringify(nextList[idx]) !== JSON.stringify(st)) {
            nextList[idx] = st;
            changed = true;
          }
        } else {
          nextList.push(st);
          changed = true;
        }
      }
      if (!changed && haStore.loaded) {
        return false;
      }
      haStore.entities = nextList;
      haStore.loaded = true;
      haStore.error = null;
      haLastSignature = JSON.stringify(nextList);
      events.dispatchEvent(new CustomEvent('ha-updated'));
      return true;
    },
    connectEvents() {
      const basePath = config.systems?.homeAssistant?.basePath;
      if (!haStore.configured || !basePath || typeof EventSource !== 'function' || haEventSource) {
        return;
      }
      const es = new EventSource(`${basePath}/api/events`);
      haEventSource = es;

      es.addEventListener('ready', (evt) => {
        try {
          const data = JSON.parse(evt.data);
          haStore.liveConnected = Boolean(data?.connected);
        } catch {
          haStore.liveConnected = false;
        }
      });

      es.addEventListener('connected', () => {
        haStore.liveConnected = true;
        haNotifiedOffline = false;
      });

      es.addEventListener('resync', () => {
        haStore.liveConnected = true;
        haStore.refresh();
      });

      es.addEventListener('state', (evt) => {
        haStore.liveConnected = true;
        try {
          const data = JSON.parse(evt.data);
          if (data?.entity) {
            haStore.applyEntityUpdate(data.entity);
          }
        } catch {
          // Ignore malformed event
        }
      });

      es.addEventListener('removed', (evt) => {
        haStore.liveConnected = true;
        try {
          const data = JSON.parse(evt.data);
          if (data?.entity_id) {
            haStore.removeEntity(data.entity_id);
          }
        } catch {
          // Ignore malformed event
        }
      });

      es.onerror = () => {
        haStore.liveConnected = false;
      };
    },
    disconnectEvents() {
      if (haEventSource) {
        haEventSource.close();
        haEventSource = null;
      }
      haStore.liveConnected = false;
    },
    async refresh() {
      if (!haStore.configured) {
        haStore.loaded = true;
        haStore.error = null;
        events.dispatchEvent(new CustomEvent('ha-updated'));
        return;
      }
      if (haInFlight) {
        return haInFlight;
      }
      haInFlight = (async () => {
        let shouldNotify = false;
        try {
          const res = await api.ha.getStates();
          const nextEntities = Array.isArray(res?.entities) ? res.entities : [];
          const nextSignature = JSON.stringify(nextEntities);
          const wasLoaded = haStore.loaded;
          const hadError = Boolean(haStore.error);

          haStore.loaded = true;
          haStore.error = null;
          haNotifiedOffline = false;
          haLastPollAt = Date.now();

          if (!wasLoaded || hadError || nextSignature !== haLastSignature) {
            haStore.entities = nextEntities;
            haLastSignature = nextSignature;
            shouldNotify = true;
          }
        } catch (err) {
          haStore.error = err.message;
          shouldNotify = true;
          if (!haNotifiedOffline) {
            haNotifiedOffline = true;
            notify(`Home Assistant offline: ${err.message}`, 'error');
          }
        } finally {
          haInFlight = null;
          if (shouldNotify) {
            events.dispatchEvent(new CustomEvent('ha-updated'));
          }
        }
      })();
      return haInFlight;
    },
    async callService(domain, service, payload, optimisticPatch) {
      const entityId = typeof payload?.entity_id === 'string' ? payload.entity_id : null;
      let snapshot = null;

      if (optimisticPatch && entityId) {
        const idx = haStore.entities.findIndex((e) => e.entity_id === entityId);
        if (idx !== -1) {
          const prev = haStore.entities[idx];
          snapshot = { idx, entity: cloneEntity(prev) };
          const patched = {
            ...prev,
            ...(optimisticPatch.state !== undefined ? { state: optimisticPatch.state } : {}),
            attributes: optimisticPatch.attributes
              ? { ...(prev.attributes || {}), ...optimisticPatch.attributes }
              : prev.attributes,
          };
          const nextList = [...haStore.entities];
          nextList[idx] = patched;
          haStore.entities = nextList;
          haLastSignature = JSON.stringify(nextList);
          events.dispatchEvent(new CustomEvent('ha-updated'));
        }
      }

      try {
        const res = await api.ha.callService(domain, service, payload);
        if (Array.isArray(res?.states) && res.states.length > 0) {
          haStore.applyStates(
            res.states,
            optimisticPatch ? entityId : null,
            snapshot?.entity?.state
          );
        }
        if (entityId) {
          clearHaReconcileTimer(entityId);
          const delayMs = haStore.liveConnected ? 1800 : 650;
          const timer = setTimeout(() => {
            haReconcileTimers.delete(entityId);
            haStore.refresh();
          }, delayMs);
          haReconcileTimers.set(entityId, timer);
        }
      } catch (err) {
        if (snapshot) {
          const rollbackList = [...haStore.entities];
          const curIdx = rollbackList.findIndex((e) => e.entity_id === entityId);
          if (curIdx !== -1) {
            rollbackList[curIdx] = snapshot.entity;
            haStore.entities = rollbackList;
            haLastSignature = JSON.stringify(rollbackList);
            events.dispatchEvent(new CustomEvent('ha-updated'));
          }
        }
        throw err;
      }
    },
  };

  function hasMountedHaWidget() {
    return HA_WIDGET_IDS.some((id) => mountedInstances.has(id));
  }

  function refreshAll() {
    let haRefreshed = false;
    for (const [id, instance] of mountedInstances.entries()) {
      if (HA_WIDGET_IDS.includes(id)) {
        if (!haRefreshed) {
          haRefreshed = true;
          haStore.refresh();
        }
      } else if (typeof instance.refresh === 'function') {
        instance.refresh();
      }
    }
  }

  function refreshById(id) {
    const inst = mountedInstances.get(id);
    if (inst && typeof inst.refresh === 'function') {
      inst.refresh();
    }
  }

  const ctx = {
    config,
    api,
    events,
    ha: haStore,
    notify,
    setServerStatus,
    getSelectedRoom,
    setSelectedRoom,
    getPinnedHaEntities,
    togglePinnedHaEntity,
    movePinnedHaEntity,
    reorderPinnedHaEntity,
    getHaControlOrder,
    reorderHaControl,
    getSonosFavoriteOrder,
    reorderSonosFavorite,
    getHiddenHaSensors,
    toggleHiddenHaSensor,
    showAllHaSensors,
    getHaSensorOrder,
    reorderHaSensor,
    refreshAll,
  };

  function mountGrid() {
    for (const inst of mountedInstances.values()) {
      if (typeof inst.destroy === 'function') {
        inst.destroy();
      }
    }
    mountedInstances.clear();
    gridEl.replaceChildren();

    const enabledWidgets = layout.filter((w) => w.enabled);
    if (enabledWidgets.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'widget-card';
      const notice = document.createElement('div');
      notice.className = 'empty-state';
      notice.textContent = 'All widgets are hidden. Tap Customize to enable system controls.';
      empty.appendChild(notice);
      gridEl.appendChild(empty);
      return;
    }

    for (const item of enabledWidgets) {
      const def = widgetMap.get(item.id);
      if (!def) {
        continue;
      }
      const section = document.createElement('section');
      section.className = `widget-card ${item.wide ? 'widget-wide' : 'widget-normal'}`;
      section.dataset.widgetId = item.id;
      section.dataset.dragId = item.id;
      gridEl.appendChild(section);

      const inst = def.mount(section, ctx);
      if (inst) {
        mountedInstances.set(item.id, inst);
      }

      const headerEl = section.querySelector('.widget-header');
      if (headerEl) {
        const handleTarget = headerEl.querySelector('.widget-title-group') || headerEl;
        const handle = document.createElement('span');
        handle.className = 'widget-drag-handle';
        handle.title = 'Drag to reorder widget';
        handle.setAttribute('aria-hidden', 'true');
        handle.textContent = '⋮⋮';
        handleTarget.prepend(handle);
      }
    }

    if (hasMountedHaWidget()) {
      haStore.connectEvents();
      if (!haStore.loaded) {
        haStore.refresh();
      }
    } else {
      haStore.disconnectEvents();
    }
  }

  function renderCustomizeList() {
    customizeList.replaceChildren();
    layout.forEach((item, index) => {
      const def = widgetMap.get(item.id);
      if (!def) {
        return;
      }

      const li = document.createElement('li');
      li.className = 'customize-item';
      li.dataset.dragId = item.id;

      const dragGrip = document.createElement('span');
      dragGrip.className = 'drag-handle';
      dragGrip.title = 'Drag to reorder';
      dragGrip.setAttribute('aria-hidden', 'true');
      dragGrip.textContent = '⋮⋮';

      const info = document.createElement('div');
      info.className = 'customize-item-info';
      const t = document.createElement('div');
      t.className = 'customize-item-title';
      t.textContent = def.title;
      const d = document.createElement('div');
      d.className = 'customize-item-desc';
      d.textContent = def.description;
      info.append(t, d);

      const controls = document.createElement('div');
      controls.className = 'customize-item-controls';

      const toggleBtn = document.createElement('button');
      toggleBtn.type = 'button';
      toggleBtn.className = `btn btn-sm ${item.enabled ? 'btn-success' : 'btn-secondary'}`;
      toggleBtn.textContent = item.enabled ? 'Visible' : 'Hidden';
      toggleBtn.addEventListener('click', () => {
        item.enabled = !item.enabled;
        saveLayout(layout);
        renderCustomizeList();
        function reorderLayoutWidget(fromId, toId, placeAfter) {
    const newOrder = reorderIdList(
      layout.map((w) => w.id),
      layout.map((w) => w.id),
      fromId,
      toId,
      placeAfter
    );
    const byId = new Map(layout.map((w) => [w.id, w]));
    layout = newOrder.map((id) => byId.get(id)).filter(Boolean);
    saveLayout(layout);
    renderCustomizeList();
    mountGrid();
  }

  enableDragReorder(gridEl, {
    itemSelector: '.widget-card[data-drag-id]',
    handleSelector: '.widget-header',
    ignoreSelector: 'button, input, select, a, .volume-slider',
    orientation: 'grid',
    getId: (el) => el.dataset.dragId,
    onReorder: reorderLayoutWidget,
  });

  enableDragReorder(customizeList, {
    itemSelector: '.customize-item[data-drag-id]',
    handleSelector: '.customize-item',
    ignoreSelector: 'button, input, select',
    orientation: 'vertical',
    getId: (el) => el.dataset.dragId,
    onReorder: reorderLayoutWidget,
  });

  mountGrid();
      });

      const sizeBtn = document.createElement('button');
      sizeBtn.type = 'button';
      sizeBtn.className = `btn btn-sm ${item.wide ? 'is-active' : 'btn-secondary'}`;
      sizeBtn.textContent = item.wide ? 'Wide' : 'Normal';
      sizeBtn.addEventListener('click', () => {
        item.wide = !item.wide;
        saveLayout(layout);
        renderCustomizeList();
        function reorderLayoutWidget(fromId, toId, placeAfter) {
    const newOrder = reorderIdList(
      layout.map((w) => w.id),
      layout.map((w) => w.id),
      fromId,
      toId,
      placeAfter
    );
    const byId = new Map(layout.map((w) => [w.id, w]));
    layout = newOrder.map((id) => byId.get(id)).filter(Boolean);
    saveLayout(layout);
    renderCustomizeList();
    mountGrid();
  }

  enableDragReorder(gridEl, {
    itemSelector: '.widget-card[data-drag-id]',
    handleSelector: '.widget-header',
    ignoreSelector: 'button, input, select, a, .volume-slider',
    orientation: 'grid',
    getId: (el) => el.dataset.dragId,
    onReorder: reorderLayoutWidget,
  });

  enableDragReorder(customizeList, {
    itemSelector: '.customize-item[data-drag-id]',
    handleSelector: '.customize-item',
    ignoreSelector: 'button, input, select',
    orientation: 'vertical',
    getId: (el) => el.dataset.dragId,
    onReorder: reorderLayoutWidget,
  });

  mountGrid();
      });

      const upBtn = document.createElement('button');
      upBtn.type = 'button';
      upBtn.className = 'btn btn-sm btn-secondary';
      upBtn.textContent = 'Up';
      upBtn.disabled = index === 0;
      upBtn.addEventListener('click', () => {
        if (index === 0) {
          return;
        }
        const prev = layout[index - 1];
        layout[index - 1] = item;
        layout[index] = prev;
        saveLayout(layout);
        renderCustomizeList();
        function reorderLayoutWidget(fromId, toId, placeAfter) {
    const newOrder = reorderIdList(
      layout.map((w) => w.id),
      layout.map((w) => w.id),
      fromId,
      toId,
      placeAfter
    );
    const byId = new Map(layout.map((w) => [w.id, w]));
    layout = newOrder.map((id) => byId.get(id)).filter(Boolean);
    saveLayout(layout);
    renderCustomizeList();
    mountGrid();
  }

  enableDragReorder(gridEl, {
    itemSelector: '.widget-card[data-drag-id]',
    handleSelector: '.widget-header',
    ignoreSelector: 'button, input, select, a, .volume-slider',
    orientation: 'grid',
    getId: (el) => el.dataset.dragId,
    onReorder: reorderLayoutWidget,
  });

  enableDragReorder(customizeList, {
    itemSelector: '.customize-item[data-drag-id]',
    handleSelector: '.customize-item',
    ignoreSelector: 'button, input, select',
    orientation: 'vertical',
    getId: (el) => el.dataset.dragId,
    onReorder: reorderLayoutWidget,
  });

  mountGrid();
      });

      const downBtn = document.createElement('button');
      downBtn.type = 'button';
      downBtn.className = 'btn btn-sm btn-secondary';
      downBtn.textContent = 'Down';
      downBtn.disabled = index === layout.length - 1;
      downBtn.addEventListener('click', () => {
        if (index === layout.length - 1) {
          return;
        }
        const next = layout[index + 1];
        layout[index + 1] = item;
        layout[index] = next;
        saveLayout(layout);
        renderCustomizeList();
        function reorderLayoutWidget(fromId, toId, placeAfter) {
    const newOrder = reorderIdList(
      layout.map((w) => w.id),
      layout.map((w) => w.id),
      fromId,
      toId,
      placeAfter
    );
    const byId = new Map(layout.map((w) => [w.id, w]));
    layout = newOrder.map((id) => byId.get(id)).filter(Boolean);
    saveLayout(layout);
    renderCustomizeList();
    mountGrid();
  }

  enableDragReorder(gridEl, {
    itemSelector: '.widget-card[data-drag-id]',
    handleSelector: '.widget-header',
    ignoreSelector: 'button, input, select, a, .volume-slider',
    orientation: 'grid',
    getId: (el) => el.dataset.dragId,
    onReorder: reorderLayoutWidget,
  });

  enableDragReorder(customizeList, {
    itemSelector: '.customize-item[data-drag-id]',
    handleSelector: '.customize-item',
    ignoreSelector: 'button, input, select',
    orientation: 'vertical',
    getId: (el) => el.dataset.dragId,
    onReorder: reorderLayoutWidget,
  });

  mountGrid();
      });

      controls.append(toggleBtn, sizeBtn, upBtn, downBtn);
      li.append(dragGrip, info, controls);
      customizeList.appendChild(li);
    });
  }

  function setCustomizeOpen(open) {
    customizePanel.hidden = !open;
    btnCustomize.setAttribute('aria-expanded', String(open));
    btnCustomize.classList.toggle('is-active', open);
    if (open) {
      renderCustomizeList();
    }
  }

  btnCustomize.addEventListener('click', () => {
    setCustomizeOpen(customizePanel.hidden);
  });

  btnCloseCustomize.addEventListener('click', () => {
    setCustomizeOpen(false);
  });

  if (btnSaveDeviceName && deviceNameInput) {
    btnSaveDeviceName.addEventListener('click', async () => {
      deviceName = deviceNameInput.value.trim();
      try {
        await flushDeviceSettings();
        notify(
          deviceName ? `Saved device name "${deviceName}"` : 'Cleared device name',
          'success'
        );
      } catch (err) {
        notify(`Could not save device name: ${err.message}`, 'error');
      }
    });
  }

  btnResetLayout.addEventListener('click', async () => {
    if (persistTimer) {
      clearTimeout(persistTimer);
      persistTimer = null;
    }
    layout = getDefaultLayout(config.dashboard?.widgets);
    deviceName = '';
    haPinnedEntities = [];
    haControlOrder = [];
    sonosFavoriteOrder = [];
    haHiddenSensors = [];
    haSensorOrder = [];
    if (deviceNameInput) {
      deviceNameInput.value = '';
    }
    try {
      localStorage.removeItem(LAYOUT_STORAGE_KEY);
      localStorage.removeItem(HA_PINNED_STORAGE_KEY);
      localStorage.removeItem(HA_CONTROL_ORDER_STORAGE_KEY);
      localStorage.removeItem(SONOS_FAV_ORDER_STORAGE_KEY);
      localStorage.removeItem(HA_HIDDEN_SENSORS_STORAGE_KEY);
      localStorage.removeItem(HA_SENSOR_ORDER_STORAGE_KEY);
    } catch {
      // Ignore
    }
    events.dispatchEvent(new CustomEvent('ha-pins-changed'));
    events.dispatchEvent(new CustomEvent('ha-order-changed'));
    events.dispatchEvent(new CustomEvent('sonos-order-changed'));
    events.dispatchEvent(new CustomEvent('ha-sensors-changed'));
    if (isMysqlStorage) {
      try {
        await api.dashboard.resetDeviceSettings(deviceInfo.id);
      } catch (err) {
        notify(`Could not reset server settings: ${err.message}`, 'error');
      }
    }
    renderCustomizeList();
    mountGrid();
    notify('Dashboard layout reset to defaults', 'success');
  });

  btnPauseAll.addEventListener('click', async () => {
    try {
      await api.sonos.pauseAll();
      notify('Paused all Sonos rooms', 'success');
      refreshById('sonos-player');
    } catch (err) {
      notify(`Pause All failed: ${err.message}`, 'error');
    }
  });

  btnResumeAll.addEventListener('click', async () => {
    try {
      await api.sonos.resumeAll();
      notify('Resumed Sonos playback', 'success');
      refreshById('sonos-player');
    } catch (err) {
      notify(`Resume All failed: ${err.message}`, 'error');
    }
  });

  btnRefreshAll.addEventListener('click', () => {
    refreshAll();
    notify('Refreshing systems...', 'info');
  });

  function reorderLayoutWidget(fromId, toId, placeAfter) {
    const newOrder = reorderIdList(
      layout.map((w) => w.id),
      layout.map((w) => w.id),
      fromId,
      toId,
      placeAfter
    );
    const byId = new Map(layout.map((w) => [w.id, w]));
    layout = newOrder.map((id) => byId.get(id)).filter(Boolean);
    saveLayout(layout);
    renderCustomizeList();
    mountGrid();
  }

  enableDragReorder(gridEl, {
    itemSelector: '.widget-card[data-drag-id]',
    handleSelector: '.widget-header',
    ignoreSelector: 'button, input, select, a, .volume-slider',
    orientation: 'grid',
    getId: (el) => el.dataset.dragId,
    onReorder: reorderLayoutWidget,
  });

  enableDragReorder(customizeList, {
    itemSelector: '.customize-item[data-drag-id]',
    handleSelector: '.customize-item',
    ignoreSelector: 'button, input, select',
    orientation: 'vertical',
    getId: (el) => el.dataset.dragId,
    onReorder: reorderLayoutWidget,
  });

  mountGrid();

  // Visibility-aware background polling (SSE handles instant HA updates when live)
  setInterval(() => {
    if (!document.hidden) {
      refreshById('sonos-player');
      if (hasMountedHaWidget()) {
        const now = Date.now();
        if (!haStore.liveConnected || now - haLastPollAt >= 60000) {
          haStore.refresh();
        }
      }
    }
  }, 5000);

  setInterval(() => {
    if (!document.hidden) {
      refreshById('hs100');
    }
  }, 15000);
}

initDashboard();
