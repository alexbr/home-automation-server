import { enableDragReorder } from '../drag-reorder.js';
import {
  CONTROL_DOMAINS,
  compareByName,
  isActiveControl,
  isPrimaryControl,
  matchesSearch,
  supportsBrightness,
} from './ha-utils.js';

export const haControlsWidget = {
  id: 'ha-controls',
  title: 'Lights & Switches',
  description: 'Home Assistant lights, switches, fans, locks, and covers',

  mount(container, ctx) {
    let filterText = '';
    const initialPins = ctx.getPinnedHaEntities?.() || [];
    let activeTab = initialPins.length > 0 ? 'pinned' : 'lights';
    let currentVisibleIds = [];
    const unlockPending = new Map();
    let brightnessTimer = null;
    let isDraggingBrightness = false;

    const header = document.createElement('div');
    header.className = 'widget-header';
    const titleGroup = document.createElement('div');
    titleGroup.className = 'widget-title-group';
    const titleEl = document.createElement('h2');
    titleEl.className = 'widget-title';
    titleEl.textContent = 'Lights & Switches';
    const countBadge = document.createElement('span');
    countBadge.className = 'badge';
    countBadge.textContent = '0';
    titleGroup.append(titleEl, countBadge);

    const refreshBtn = document.createElement('button');
    refreshBtn.type = 'button';
    refreshBtn.className = 'btn btn-sm btn-secondary';
    refreshBtn.textContent = 'Reload';
    refreshBtn.addEventListener('click', () => ctx.ha.refresh());

    header.append(titleGroup, refreshBtn);

    const tabsRow = document.createElement('div');
    tabsRow.className = 'ha-filter-tabs';
    tabsRow.hidden = true;

    const filterRow = document.createElement('div');
    filterRow.className = 'filter-row';
    filterRow.hidden = true;
    const filterInput = document.createElement('input');
    filterInput.type = 'search';
    filterInput.className = 'text-input';
    filterInput.placeholder = 'Filter lights and switches...';
    filterInput.addEventListener('input', () => {
      filterText = filterInput.value.trim().toLowerCase();
      render();
    });
    filterRow.appendChild(filterInput);

    const listEl = document.createElement('div');
    listEl.className = 'ha-controls-list';

    container.append(header, tabsRow, filterRow, listEl);

    const invoke = async (domain, service, payload, label, optimisticPatch) => {
      try {
        await ctx.ha.callService(domain, service, payload, optimisticPatch);
        if (label) {
          ctx.notify(label, 'success');
        }
      } catch (err) {
        ctx.notify(`Home Assistant error: ${err.message}`, 'error');
      }
    };

    function createPinButton(entity, isPinned) {
      const pinBtn = document.createElement('button');
      pinBtn.type = 'button';
      pinBtn.className = `btn btn-sm ha-pin-btn ${isPinned ? 'is-pinned' : ''}`;
      pinBtn.textContent = isPinned ? '★' : '☆';
      pinBtn.setAttribute('aria-pressed', String(isPinned));
      pinBtn.setAttribute(
        'aria-label',
        `${isPinned ? 'Unpin' : 'Pin'} ${entity.friendly_name || entity.entity_id}`
      );
      pinBtn.title = isPinned ? 'Unpin from this device' : 'Pin to this device';
      pinBtn.addEventListener('click', () => {
        ctx.togglePinnedHaEntity?.(entity.entity_id);
      });
      return pinBtn;
    }

    function renderEntityRow(entity, isPinned) {
      const row = document.createElement('div');
      row.className = 'ha-control-item';
      row.dataset.dragId = entity.entity_id;

      const top = document.createElement('div');
      top.className = 'plug-row';

      const grip = document.createElement('span');
      grip.className = 'drag-handle';
      grip.title = 'Drag to reorder';
      grip.setAttribute('aria-hidden', 'true');
      grip.textContent = '⋮⋮';

      const meta = document.createElement('div');
      meta.className = 'plug-meta';
      const nameEl = document.createElement('div');
      nameEl.className = 'plug-name';
      nameEl.textContent = entity.friendly_name || entity.entity_id;
      const subEl = document.createElement('div');
      subEl.className = 'plug-host';
      subEl.textContent = `${entity.domain} · ${entity.state}`;
      meta.append(nameEl, subEl);

      const actions = document.createElement('div');
      actions.className = 'ha-control-actions';
      const pinBtn = createPinButton(entity, isPinned);

      if (entity.domain === 'lock') {
        const isLocked = entity.state === 'locked';
        const btn = document.createElement('button');
        btn.type = 'button';
        const pendingConfirm = unlockPending.get(entity.entity_id) === true;
        btn.className = `plug-toggle ${isLocked ? 'is-on' : 'is-off'}`;
        btn.textContent = pendingConfirm ? 'Tap to unlock' : isLocked ? 'Locked' : 'Unlocked';
        btn.addEventListener('click', async () => {
          if (isLocked && !unlockPending.get(entity.entity_id)) {
            unlockPending.set(entity.entity_id, true);
            render();
            setTimeout(() => {
              if (unlockPending.get(entity.entity_id)) {
                unlockPending.delete(entity.entity_id);
                render();
              }
            }, 3500);
            return;
          }
          unlockPending.delete(entity.entity_id);
          await invoke(
            'lock',
            isLocked ? 'unlock' : 'lock',
            { entity_id: entity.entity_id },
            `${entity.friendly_name}: ${isLocked ? 'Unlocking' : 'Locking'}`,
            { state: isLocked ? 'unlocked' : 'locked' }
          );
        });
        actions.append(pinBtn, btn);
        top.append(grip, meta, actions);
        row.appendChild(top);
        return row;
      }

      if (entity.domain === 'cover') {
        const controls = document.createElement('div');
        controls.className = 'cover-controls';
        for (const action of [
          { svc: 'open_cover', label: 'Open' },
          { svc: 'stop_cover', label: 'Stop' },
          { svc: 'close_cover', label: 'Close' },
        ]) {
          const btn = document.createElement('button');
          btn.type = 'button';
          btn.className = 'btn btn-sm btn-secondary';
          btn.textContent = action.label;
          btn.addEventListener('click', () => {
            const patch =
              action.svc === 'open_cover'
                ? { state: 'open' }
                : action.svc === 'close_cover'
                  ? { state: 'closed' }
                  : undefined;
            invoke(
              'cover',
              action.svc,
              { entity_id: entity.entity_id },
              `${entity.friendly_name}: ${action.label}`,
              patch
            );
          });
          controls.appendChild(btn);
        }
        actions.append(pinBtn, controls);
        top.append(grip, meta, actions);
        row.appendChild(top);
        return row;
      }

      const isOn = entity.state === 'on';
      const isUnavailable = entity.state === 'unavailable' || entity.state === 'unknown';
      const toggleBtn = document.createElement('button');
      toggleBtn.type = 'button';
      toggleBtn.className = `plug-toggle ${isOn ? 'is-on' : 'is-off'}`;
      toggleBtn.textContent = isUnavailable ? entity.state : isOn ? 'ON' : 'OFF';
      toggleBtn.setAttribute('aria-pressed', String(isOn));
      toggleBtn.addEventListener('click', async () => {
        await invoke(
          entity.domain,
          'toggle',
          { entity_id: entity.entity_id },
          `${entity.friendly_name}: ${isOn ? 'OFF' : 'ON'}`,
          { state: isOn ? 'off' : 'on' }
        );
      });

      actions.append(pinBtn, toggleBtn);
      top.append(grip, meta, actions);
      row.appendChild(top);

      if (entity.domain === 'light' && isOn && supportsBrightness(entity)) {
        const rawBrightness = Number(entity.attributes?.brightness);
        const initialPct = Number.isFinite(rawBrightness)
          ? Math.max(1, Math.round((rawBrightness / 255) * 100))
          : 100;

        const sliderRow = document.createElement('div');
        sliderRow.className = 'ha-light-slider-row';

        const pctLabel = document.createElement('span');
        pctLabel.className = 'volume-value';
        pctLabel.textContent = `${initialPct}%`;

        const slider = document.createElement('input');
        slider.type = 'range';
        slider.min = '1';
        slider.max = '100';
        slider.value = String(initialPct);
        slider.className = 'volume-slider';
        slider.setAttribute('aria-label', `${entity.friendly_name} brightness`);

        const sendBrightness = (pct) => {
          const level = Number(pct);
          invoke(
            'light',
            'turn_on',
            {
              entity_id: entity.entity_id,
              brightness_pct: level,
            },
            null,
            {
              state: 'on',
              attributes: { brightness: Math.round((level / 100) * 255) },
            }
          );
        };

        slider.addEventListener('pointerdown', () => {
          isDraggingBrightness = true;
        });

        slider.addEventListener('input', () => {
          isDraggingBrightness = true;
          pctLabel.textContent = `${slider.value}%`;
          if (brightnessTimer) {
            clearTimeout(brightnessTimer);
          }
          brightnessTimer = setTimeout(() => {
            sendBrightness(slider.value);
          }, 180);
        });

        const finishBrightness = () => {
          if (!isDraggingBrightness) {
            return;
          }
          isDraggingBrightness = false;
          if (brightnessTimer) {
            clearTimeout(brightnessTimer);
            brightnessTimer = null;
          }
          sendBrightness(slider.value);
        };

        slider.addEventListener('pointerup', finishBrightness);
        slider.addEventListener('change', finishBrightness);

        sliderRow.append(slider, pctLabel);
        row.appendChild(sliderRow);
      }

      return row;
    }

    function render() {
      if (isDraggingBrightness) {
        return;
      }
      const { entities, loaded, error, configured } = ctx.ha;

      if (!configured) {
        countBadge.textContent = '0';
        tabsRow.hidden = true;
        filterRow.hidden = true;
        const prevScroll = listEl.scrollTop;
      listEl.replaceChildren();
        const empty = document.createElement('div');
        empty.className = 'empty-state';
        empty.textContent = 'Home Assistant is not configured in settings.json.';
        listEl.appendChild(empty);
        return;
      }

      if (error && !loaded) {
        countBadge.textContent = 'Offline';
        tabsRow.hidden = true;
        filterRow.hidden = true;
        const prevScroll = listEl.scrollTop;
      listEl.replaceChildren();
        const empty = document.createElement('div');
        empty.className = 'empty-state';
        empty.textContent = `Home Assistant unavailable: ${error}`;
        listEl.appendChild(empty);
        return;
      }

      const controls = entities.filter((e) => CONTROL_DOMAINS.has(e.domain));
      const pinnedSet = new Set(ctx.getPinnedHaEntities?.() || []);

      const pinnedList = controls.filter((e) => pinnedSet.has(e.entity_id));
      const lightsList = controls.filter(isPrimaryControl);
      const activeList = controls.filter(isActiveControl);

      const tabGroups = {
        pinned: pinnedList,
        lights: lightsList,
        on: activeList,
        all: controls,
      };

      const tabDefs = [
        { id: 'pinned', label: 'Pinned', count: pinnedList.length },
        { id: 'lights', label: 'Lights & Fans', count: lightsList.length },
        { id: 'on', label: 'On Now', count: activeList.length },
        { id: 'all', label: 'All', count: controls.length },
      ];

      tabsRow.replaceChildren();
      tabsRow.hidden = controls.length === 0;
      for (const tab of tabDefs) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = `btn btn-sm ha-tab-btn ${activeTab === tab.id ? 'is-active' : ''}`;
        btn.textContent = `${tab.label} (${tab.count})`;
        btn.setAttribute('aria-pressed', String(activeTab === tab.id));
        btn.addEventListener('click', () => {
          activeTab = tab.id;
          render();
        });
        tabsRow.appendChild(btn);
      }

      filterRow.hidden = controls.length <= 6;

      const customOrder = ctx.getHaControlOrder?.() || [];
      const orderIndex = new Map(customOrder.map((id, idx) => [id, idx]));
      const scoped = tabGroups[activeTab] || controls;
      const filtered = scoped
        .filter((e) => matchesSearch(e, filterText))
        .sort((a, b) => {
          const idxA = orderIndex.get(a.entity_id);
          const idxB = orderIndex.get(b.entity_id);
          if (idxA !== undefined && idxB !== undefined) {
            return idxA - idxB;
          }
          if (idxA !== undefined) {
            return -1;
          }
          if (idxB !== undefined) {
            return 1;
          }
          return compareByName(a, b);
        });
      currentVisibleIds = filtered.map((e) => e.entity_id);

      countBadge.textContent =
        filtered.length === controls.length
          ? String(controls.length)
          : `${filtered.length}/${controls.length}`;

      const prevScroll = listEl.scrollTop;
      listEl.replaceChildren();

      if (!loaded) {
        const loading = document.createElement('div');
        loading.className = 'empty-state';
        loading.textContent = 'Loading Home Assistant controls...';
        listEl.appendChild(loading);
        return;
      }

      if (filtered.length === 0) {
        const empty = document.createElement('div');
        empty.className = 'empty-state';
        if (filterText) {
          const allMatches = controls.filter((e) => matchesSearch(e, filterText));
          if (activeTab !== 'all' && allMatches.length > 0) {
            const msg = document.createElement('div');
            msg.textContent = `No matches in this tab (${allMatches.length} in All).`;
            const showAllBtn = document.createElement('button');
            showAllBtn.type = 'button';
            showAllBtn.className = 'btn btn-sm btn-secondary ha-show-all-btn';
            showAllBtn.textContent = `Show ${allMatches.length} match${allMatches.length === 1 ? '' : 'es'} in All`;
            showAllBtn.addEventListener('click', () => {
              activeTab = 'all';
              render();
            });
            empty.append(msg, showAllBtn);
          } else {
            empty.textContent = 'No matching controls.';
          }
        } else if (activeTab === 'pinned') {
          empty.textContent =
            'No pinned controls on this device yet. Tap ☆ on any item in Lights & Fans or All to pin it.';
        } else if (activeTab === 'on') {
          empty.textContent = 'No lights, fans, or switches are currently on.';
        } else {
          empty.textContent = 'No lights or switches found.';
        }
        listEl.appendChild(empty);
        return;
      }

      for (const entity of filtered) {
        listEl.appendChild(renderEntityRow(entity, pinnedSet.has(entity.entity_id)));
      }
      if (prevScroll > 0) {
        listEl.scrollTop = prevScroll;
      }
    }

    const dragController = enableDragReorder(listEl, {
      itemSelector: '.ha-control-item[data-drag-id]',
      orientation: 'vertical',
      ignoreSelector: 'input, select, textarea, button, .volume-slider',
      getId: (el) => el.dataset.dragId,
      onReorder: (fromId, toId, placeAfter) => {
        ctx.reorderHaControl?.(fromId, toId, placeAfter, currentVisibleIds);
      },
    });

    const onUpdated = () => render();
    ctx.events.addEventListener('ha-updated', onUpdated);
    ctx.events.addEventListener('ha-pins-changed', onUpdated);
    ctx.events.addEventListener('ha-order-changed', onUpdated);
    render();

    return {
      refresh() {
        return ctx.ha.refresh();
      },
      destroy() {
        dragController.destroy();
        ctx.events.removeEventListener('ha-updated', onUpdated);
        ctx.events.removeEventListener('ha-pins-changed', onUpdated);
        ctx.events.removeEventListener('ha-order-changed', onUpdated);
        if (brightnessTimer) {
          clearTimeout(brightnessTimer);
        }
      },
    };
  },
};
