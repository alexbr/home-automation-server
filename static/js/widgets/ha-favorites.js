import { enableDragReorder } from '../drag-reorder.js';
import {
  CONTROL_DOMAINS,
  compareByName,
  isPrimaryControl,
  matchesSearch,
  supportsBrightness,
} from './ha-utils.js';

export const haFavoritesWidget = {
  id: 'ha-favorites',
  title: 'Favorite Lights & Switches',
  description: 'Fast one-tap access to your pinned lights, fans, and switches',

  mount(container, ctx) {
    let isEditing = false;
    let pickerScope = 'lights';
    let pickerSearch = '';
    const unlockPending = new Map();
    let brightnessTimer = null;
    let isDraggingBrightness = false;

    const header = document.createElement('div');
    header.className = 'widget-header';
    const titleGroup = document.createElement('div');
    titleGroup.className = 'widget-title-group';
    const titleEl = document.createElement('h2');
    titleEl.className = 'widget-title';
    titleEl.textContent = 'Favorite Lights & Switches';
    const countBadge = document.createElement('span');
    countBadge.className = 'badge';
    countBadge.textContent = '0';
    titleGroup.append(titleEl, countBadge);

    const headerActions = document.createElement('div');
    headerActions.className = 'ha-fav-header-actions';
    const editBtn = document.createElement('button');
    editBtn.type = 'button';
    editBtn.className = 'btn btn-sm btn-secondary';
    editBtn.textContent = 'Edit';
    editBtn.setAttribute('aria-pressed', 'false');
    editBtn.addEventListener('click', () => {
      isEditing = !isEditing;
      render();
    });

    const refreshBtn = document.createElement('button');
    refreshBtn.type = 'button';
    refreshBtn.className = 'btn btn-sm btn-secondary';
    refreshBtn.textContent = 'Reload';
    refreshBtn.addEventListener('click', () => ctx.ha.refresh());

    headerActions.append(editBtn, refreshBtn);
    header.append(titleGroup, headerActions);

    const statusEl = document.createElement('div');
    statusEl.className = 'empty-state';
    statusEl.hidden = true;

    const viewContainer = document.createElement('div');

    const editorContainer = document.createElement('div');
    editorContainer.className = 'ha-fav-editor';
    editorContainer.hidden = true;

    const orderSection = document.createElement('div');
    orderSection.className = 'ha-fav-editor-section';
    const orderHeading = document.createElement('h3');
    orderHeading.className = 'ha-fav-editor-heading';
    orderHeading.textContent = 'Pinned Order';
    const orderListEl = document.createElement('div');
    orderListEl.className = 'ha-fav-order-list';
    orderSection.append(orderHeading, orderListEl);

    const pickerSection = document.createElement('div');
    pickerSection.className = 'ha-fav-editor-section';
    const pickerHeading = document.createElement('h3');
    pickerHeading.className = 'ha-fav-editor-heading';
    pickerHeading.textContent = 'Add / Remove Controls';

    const pickerToolbar = document.createElement('div');
    pickerToolbar.className = 'ha-fav-picker-toolbar';
    const scopePills = document.createElement('div');
    scopePills.className = 'ha-filter-tabs';

    const scopeLightsBtn = document.createElement('button');
    scopeLightsBtn.type = 'button';
    scopeLightsBtn.className = 'btn btn-sm ha-tab-btn is-active';
    scopeLightsBtn.textContent = 'Lights & Fans';
    scopeLightsBtn.addEventListener('click', () => {
      pickerScope = 'lights';
      render();
    });

    const scopeAllBtn = document.createElement('button');
    scopeAllBtn.type = 'button';
    scopeAllBtn.className = 'btn btn-sm ha-tab-btn';
    scopeAllBtn.textContent = 'All';
    scopeAllBtn.addEventListener('click', () => {
      pickerScope = 'all';
      render();
    });

    scopePills.append(scopeLightsBtn, scopeAllBtn);

    const pickerInput = document.createElement('input');
    pickerInput.type = 'search';
    pickerInput.className = 'text-input';
    pickerInput.placeholder = 'Filter to add...';
    pickerInput.addEventListener('input', () => {
      pickerSearch = pickerInput.value.trim().toLowerCase();
      render();
    });

    pickerToolbar.append(scopePills, pickerInput);

    const pickerListEl = document.createElement('div');
    pickerListEl.className = 'ha-fav-picker-list';

    pickerSection.append(pickerHeading, pickerToolbar, pickerListEl);
    editorContainer.append(orderSection, pickerSection);

    container.append(header, statusEl, viewContainer, editorContainer);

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

    function formatTileState(entity, pendingUnlock) {
      if (entity.domain === 'lock') {
        if (pendingUnlock) {
          return { active: true, label: 'Tap to unlock' };
        }
        const locked = entity.state === 'locked';
        return { active: !locked, label: locked ? 'Locked' : 'Unlocked' };
      }
      if (entity.domain === 'cover') {
        const open = entity.state === 'open';
        return { active: open, label: open ? 'Open' : entity.state === 'closed' ? 'Closed' : entity.state };
      }
      if (entity.state === 'unavailable' || entity.state === 'unknown') {
        return { active: false, label: entity.state };
      }
      const isOn = entity.state === 'on';
      if (entity.domain === 'light' && isOn && supportsBrightness(entity)) {
        const rawBrightness = Number(entity.attributes?.brightness);
        if (Number.isFinite(rawBrightness)) {
          const pct = Math.max(1, Math.round((rawBrightness / 255) * 100));
          return { active: true, label: `ON · ${pct}%`, brightnessPct: pct };
        }
      }
      return { active: isOn, label: isOn ? 'ON' : 'OFF' };
    }

    function renderFavoriteTile(entity) {
      const pendingUnlock = entity.domain === 'lock' && unlockPending.get(entity.entity_id) === true;
      const stateInfo = formatTileState(entity, pendingUnlock);

      const tile = document.createElement('div');
      tile.className = `ha-fav-tile ${stateInfo.active ? 'is-on' : ''}`;
      tile.dataset.dragId = entity.entity_id;
      tile.setAttribute('role', 'button');
      tile.tabIndex = 0;

      const top = document.createElement('div');
      top.className = 'ha-fav-tile-top';

      const statusWrap = document.createElement('div');
      statusWrap.className = 'ha-fav-status';
      const dot = document.createElement('span');
      dot.className = `ha-fav-dot ${stateInfo.active ? 'is-on' : ''}`;
      const stateEl = document.createElement('span');
      stateEl.className = 'ha-fav-state';
      stateEl.textContent = stateInfo.label;
      statusWrap.append(dot, stateEl);

      const domainEl = document.createElement('span');
      domainEl.className = 'ha-fav-domain';
      domainEl.textContent = entity.domain;

      top.append(statusWrap, domainEl);

      const nameEl = document.createElement('div');
      nameEl.className = 'ha-fav-name';
      nameEl.textContent = entity.friendly_name || entity.entity_id;

      tile.append(top, nameEl);

      const triggerTileAction = async () => {
        const friendly = entity.friendly_name || entity.entity_id;
        if (entity.domain === 'lock') {
          const isLocked = entity.state === 'locked';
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
            `${friendly}: ${isLocked ? 'Unlocking' : 'Locking'}`,
            { state: isLocked ? 'unlocked' : 'locked' }
          );
          return;
        }

        if (entity.domain === 'cover') {
          const isOpen = entity.state === 'open';
          await invoke(
            'cover',
            isOpen ? 'close_cover' : 'open_cover',
            { entity_id: entity.entity_id },
            `${friendly}: ${isOpen ? 'Closing' : 'Opening'}`,
            { state: isOpen ? 'closed' : 'open' }
          );
          return;
        }

        const nextState = entity.state === 'on' ? 'off' : 'on';
        await invoke(
          entity.domain,
          'toggle',
          { entity_id: entity.entity_id },
          `${friendly}: ${nextState.toUpperCase()}`,
          { state: nextState }
        );
      };

      tile.addEventListener('click', triggerTileAction);
      tile.addEventListener('keydown', (evt) => {
        if (evt.key === 'Enter' || evt.key === ' ') {
          evt.preventDefault();
          triggerTileAction();
        }
      });

      if (entity.domain === 'light' && stateInfo.active && supportsBrightness(entity)) {
        const initialPct = stateInfo.brightnessPct ?? 100;

        const sliderRow = document.createElement('div');
        sliderRow.className = 'ha-fav-slider-row';
        sliderRow.addEventListener('click', (evt) => evt.stopPropagation());
        sliderRow.addEventListener('pointerdown', (evt) => evt.stopPropagation());

        const slider = document.createElement('input');
        slider.type = 'range';
        slider.min = '1';
        slider.max = '100';
        slider.value = String(initialPct);
        slider.className = 'volume-slider';
        slider.setAttribute('aria-label', `${entity.friendly_name || entity.entity_id} brightness`);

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

        slider.addEventListener('pointerdown', (evt) => {
          evt.stopPropagation();
          isDraggingBrightness = true;
        });

        slider.addEventListener('input', () => {
          isDraggingBrightness = true;
          stateEl.textContent = `ON · ${slider.value}%`;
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

        sliderRow.appendChild(slider);
        tile.appendChild(sliderRow);
      }

      return tile;
    }

    function renderEditor(controls, pinnedIds, pinnedEntities) {
      orderSection.hidden = pinnedEntities.length === 0;
      orderListEl.replaceChildren();

      pinnedEntities.forEach((entity, idx) => {
        const row = document.createElement('div');
        row.className = 'ha-fav-order-row';
        row.dataset.dragId = entity.entity_id;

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

        const rowControls = document.createElement('div');
        rowControls.className = 'ha-control-actions';

        const upBtn = document.createElement('button');
        upBtn.type = 'button';
        upBtn.className = 'btn btn-sm btn-secondary';
        upBtn.textContent = '↑';
        upBtn.title = 'Move up';
        upBtn.setAttribute('aria-label', `Move ${entity.friendly_name || entity.entity_id} up`);
        upBtn.disabled = idx === 0;
        upBtn.addEventListener('click', () => {
          ctx.movePinnedHaEntity?.(entity.entity_id, -1);
        });

        const downBtn = document.createElement('button');
        downBtn.type = 'button';
        downBtn.className = 'btn btn-sm btn-secondary';
        downBtn.textContent = '↓';
        downBtn.title = 'Move down';
        downBtn.setAttribute('aria-label', `Move ${entity.friendly_name || entity.entity_id} down`);
        downBtn.disabled = idx === pinnedEntities.length - 1;
        downBtn.addEventListener('click', () => {
          ctx.movePinnedHaEntity?.(entity.entity_id, 1);
        });

        const removeBtn = document.createElement('button');
        removeBtn.type = 'button';
        removeBtn.className = 'btn btn-sm btn-danger';
        removeBtn.textContent = '✕';
        removeBtn.title = 'Remove favorite';
        removeBtn.setAttribute(
          'aria-label',
          `Remove ${entity.friendly_name || entity.entity_id} from favorites`
        );
        removeBtn.addEventListener('click', () => {
          ctx.togglePinnedHaEntity?.(entity.entity_id);
        });

        rowControls.append(upBtn, downBtn, removeBtn);
        row.append(grip, meta, rowControls);
        orderListEl.appendChild(row);
      });

      const primaryControls = controls.filter(isPrimaryControl);
      scopeLightsBtn.textContent = `Lights & Fans (${primaryControls.length})`;
      scopeAllBtn.textContent = `All (${controls.length})`;
      scopeLightsBtn.classList.toggle('is-active', pickerScope === 'lights');
      scopeAllBtn.classList.toggle('is-active', pickerScope === 'all');

      const scoped = pickerScope === 'lights' ? primaryControls : controls;
      const filteredPicker = scoped
        .filter((e) => matchesSearch(e, pickerSearch))
        .sort(compareByName);

      const prevPickerScroll = pickerListEl.scrollTop;
      pickerListEl.replaceChildren();
      if (filteredPicker.length === 0) {
        const empty = document.createElement('div');
        empty.className = 'empty-state';
        empty.textContent = pickerSearch ? 'No matching controls.' : 'No controls in this group.';
        pickerListEl.appendChild(empty);
        return;
      }

      const pinnedSet = new Set(pinnedIds);
      for (const entity of filteredPicker) {
        const isPinned = pinnedSet.has(entity.entity_id);
        const row = document.createElement('div');
        row.className = 'ha-fav-order-row';

        const meta = document.createElement('div');
        meta.className = 'plug-meta';
        const nameEl = document.createElement('div');
        nameEl.className = 'plug-name';
        nameEl.textContent = entity.friendly_name || entity.entity_id;
        const subEl = document.createElement('div');
        subEl.className = 'plug-host';
        subEl.textContent = `${entity.domain} · ${entity.state}`;
        meta.append(nameEl, subEl);

        const pinBtn = document.createElement('button');
        pinBtn.type = 'button';
        pinBtn.className = `btn btn-sm ${isPinned ? 'ha-pin-btn is-pinned' : 'btn-secondary'}`;
        pinBtn.textContent = isPinned ? '★ Pinned' : '☆ Add';
        pinBtn.style.minWidth = '92px';
        pinBtn.setAttribute('aria-pressed', String(isPinned));
        pinBtn.addEventListener('click', () => {
          ctx.togglePinnedHaEntity?.(entity.entity_id);
        });

        row.append(meta, pinBtn);
        pickerListEl.appendChild(row);
      }
      if (prevPickerScroll > 0) {
        pickerListEl.scrollTop = prevPickerScroll;
      }
    }

    function render() {
      if (isDraggingBrightness) {
        return;
      }
      const { entities, loaded, error, configured } = ctx.ha;

      editBtn.textContent = isEditing ? 'Done' : 'Edit';
      editBtn.classList.toggle('is-active', isEditing);
      editBtn.setAttribute('aria-pressed', String(isEditing));

      if (!configured) {
        countBadge.textContent = '0';
        editBtn.hidden = true;
        statusEl.hidden = false;
        statusEl.textContent = 'Home Assistant is not configured in settings.json.';
        viewContainer.hidden = true;
        editorContainer.hidden = true;
        return;
      }

      if (error && !loaded) {
        countBadge.textContent = 'Offline';
        editBtn.hidden = true;
        statusEl.hidden = false;
        statusEl.textContent = `Home Assistant unavailable: ${error}`;
        viewContainer.hidden = true;
        editorContainer.hidden = true;
        return;
      }

      if (!loaded) {
        countBadge.textContent = '0';
        editBtn.hidden = true;
        statusEl.hidden = false;
        statusEl.textContent = 'Loading Home Assistant favorites...';
        viewContainer.hidden = true;
        editorContainer.hidden = true;
        return;
      }

      editBtn.hidden = false;
      statusEl.hidden = true;

      const controls = entities.filter((e) => CONTROL_DOMAINS.has(e.domain));
      const controlById = new Map(controls.map((e) => [e.entity_id, e]));
      const pinnedIds = ctx.getPinnedHaEntities?.() || [];
      const pinnedEntities = pinnedIds.map((id) => controlById.get(id)).filter(Boolean);

      countBadge.textContent = String(pinnedEntities.length);

      if (isEditing) {
        viewContainer.hidden = true;
        editorContainer.hidden = false;
        renderEditor(controls, pinnedIds, pinnedEntities);
        return;
      }

      const prevGridScroll = viewContainer.querySelector('.ha-fav-grid')?.scrollTop ?? 0;
      editorContainer.hidden = true;
      viewContainer.hidden = false;
      viewContainer.replaceChildren();

      if (pinnedEntities.length === 0) {
        const empty = document.createElement('div');
        empty.className = 'empty-state';
        const msg = document.createElement('div');
        msg.textContent = 'No favorite lights or switches pinned on this device yet.';
        const chooseBtn = document.createElement('button');
        chooseBtn.type = 'button';
        chooseBtn.className = 'btn btn-primary ha-show-all-btn';
        chooseBtn.textContent = 'Choose Favorites';
        chooseBtn.addEventListener('click', () => {
          isEditing = true;
          render();
        });
        empty.append(msg, chooseBtn);
        viewContainer.appendChild(empty);
        return;
      }

      const grid = document.createElement('div');
      grid.className = 'ha-fav-grid';
      for (const entity of pinnedEntities) {
        grid.appendChild(renderFavoriteTile(entity));
      }
      viewContainer.appendChild(grid);
      if (prevGridScroll > 0) {
        grid.scrollTop = prevGridScroll;
      }
    }

    const tileDrag = enableDragReorder(viewContainer, {
      itemSelector: '.ha-fav-tile[data-drag-id]',
      orientation: 'grid',
      getId: (el) => el.dataset.dragId,
      onReorder: (fromId, toId, placeAfter) => {
        ctx.reorderPinnedHaEntity?.(fromId, toId, placeAfter);
      },
    });

    const editorDrag = enableDragReorder(orderListEl, {
      itemSelector: '.ha-fav-order-row[data-drag-id]',
      orientation: 'vertical',
      ignoreSelector: 'button, input, select, textarea',
      getId: (el) => el.dataset.dragId,
      onReorder: (fromId, toId, placeAfter) => {
        ctx.reorderPinnedHaEntity?.(fromId, toId, placeAfter);
      },
    });

    const onUpdated = () => render();
    ctx.events.addEventListener('ha-updated', onUpdated);
    ctx.events.addEventListener('ha-pins-changed', onUpdated);
    render();

    return {
      refresh() {
        return ctx.ha.refresh();
      },
      destroy() {
        tileDrag.destroy();
        editorDrag.destroy();
        ctx.events.removeEventListener('ha-updated', onUpdated);
        ctx.events.removeEventListener('ha-pins-changed', onUpdated);
        if (brightnessTimer) {
          clearTimeout(brightnessTimer);
        }
      },
    };
  },
};
