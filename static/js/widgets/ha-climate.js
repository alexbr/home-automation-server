import { enableDragReorder } from '../drag-reorder.js';
import { compareByName, matchesSearch } from './ha-utils.js';

const SENSOR_DOMAINS = new Set(['sensor', 'binary_sensor']);

function sortSensorsWithOrder(sensors, orderList) {
  if (!Array.isArray(orderList) || orderList.length === 0) {
    return [...sensors].sort(compareByName);
  }
  const orderIndex = new Map(orderList.map((id, idx) => [id, idx]));
  return [...sensors].sort((a, b) => {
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
}

function formatSensorValue(sensor) {
  const unit = sensor.attributes?.unit_of_measurement
    ? ` ${sensor.attributes.unit_of_measurement}`
    : '';
  return `${sensor.state}${unit}`;
}

export const haClimateWidget = {
  id: 'ha-climate',
  title: 'Climate & Sensors',
  description: 'Thermostats and Home Assistant sensor readouts',

  mount(container, ctx) {
    let filterText = '';
    let editorSearch = '';
    let isEditing = false;
    let currentVisibleSensorIds = [];
    let currentEditorSensorIds = [];

    const header = document.createElement('div');
    header.className = 'widget-header';
    const titleGroup = document.createElement('div');
    titleGroup.className = 'widget-title-group';
    const titleEl = document.createElement('h2');
    titleEl.className = 'widget-title';
    titleEl.textContent = 'Climate & Sensors';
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

    const filterRow = document.createElement('div');
    filterRow.className = 'filter-row';
    filterRow.hidden = true;
    const filterInput = document.createElement('input');
    filterInput.type = 'search';
    filterInput.className = 'text-input';
    filterInput.placeholder = 'Filter sensors...';
    filterInput.addEventListener('input', () => {
      filterText = filterInput.value.trim().toLowerCase();
      render();
    });
    filterRow.appendChild(filterInput);

    const bodyEl = document.createElement('div');
    bodyEl.className = 'plug-list';

    const editorContainer = document.createElement('div');
    editorContainer.className = 'ha-sensor-editor';
    editorContainer.hidden = true;

    const editorToolbar = document.createElement('div');
    editorToolbar.className = 'ha-sensor-editor-toolbar';

    const editorMetaRow = document.createElement('div');
    editorMetaRow.className = 'ha-sensor-editor-meta';
    const hiddenCountLabel = document.createElement('span');
    hiddenCountLabel.className = 'plug-host';
    hiddenCountLabel.textContent = 'Drag rows to reorder or toggle visibility per device.';
    const showAllBtn = document.createElement('button');
    showAllBtn.type = 'button';
    showAllBtn.className = 'btn btn-sm btn-secondary';
    showAllBtn.textContent = 'Show All';
    showAllBtn.hidden = true;
    showAllBtn.addEventListener('click', () => {
      ctx.showAllHaSensors?.();
    });
    editorMetaRow.append(hiddenCountLabel, showAllBtn);

    const editorSearchInput = document.createElement('input');
    editorSearchInput.type = 'search';
    editorSearchInput.className = 'text-input';
    editorSearchInput.placeholder = 'Filter sensors to hide or reorder...';
    editorSearchInput.addEventListener('input', () => {
      editorSearch = editorSearchInput.value.trim().toLowerCase();
      render();
    });

    editorToolbar.append(editorMetaRow, editorSearchInput);

    const editorListEl = document.createElement('div');
    editorListEl.className = 'ha-sensor-editor-list';

    editorContainer.append(editorToolbar, editorListEl);
    container.append(header, filterRow, bodyEl, editorContainer);

    function renderClimateCard(entity) {
      const card = document.createElement('div');
      card.className = 'climate-card';

      const top = document.createElement('div');
      top.className = 'widget-header';
      const nameEl = document.createElement('div');
      nameEl.className = 'plug-name';
      nameEl.textContent = entity.friendly_name || entity.entity_id;
      const stateBadge = document.createElement('span');
      stateBadge.className = `badge ${entity.state !== 'off' ? 'badge-accent' : ''}`;
      stateBadge.textContent = entity.attributes?.hvac_action
        ? `${entity.state} (${entity.attributes.hvac_action})`
        : entity.state;
      top.append(nameEl, stateBadge);

      const temps = document.createElement('div');
      temps.className = 'climate-temps';

      const currentTemp = entity.attributes?.current_temperature;
      const targetTemp = entity.attributes?.temperature;

      const curBox = document.createElement('div');
      curBox.className = 'climate-temp-stat';
      const curLabel = document.createElement('span');
      curLabel.className = 'plug-host';
      curLabel.textContent = 'Current';
      const curVal = document.createElement('span');
      curVal.className = 'sensor-value';
      curVal.textContent = currentTemp !== undefined ? `${currentTemp}°` : '--';
      curBox.append(curLabel, curVal);

      const tgtBox = document.createElement('div');
      tgtBox.className = 'climate-temp-stat';
      const tgtLabel = document.createElement('span');
      tgtLabel.className = 'plug-host';
      tgtLabel.textContent = 'Target';
      const tgtVal = document.createElement('span');
      tgtVal.className = 'sensor-value';
      tgtVal.textContent = targetTemp !== undefined ? `${targetTemp}°` : '--';
      tgtBox.append(tgtLabel, tgtVal);

      temps.append(curBox, tgtBox);

      const controls = document.createElement('div');
      controls.className = 'climate-controls';

      if (typeof targetTemp === 'number') {
        const minTemp = typeof entity.attributes?.min_temp === 'number' ? entity.attributes.min_temp : 50;
        const maxTemp = typeof entity.attributes?.max_temp === 'number' ? entity.attributes.max_temp : 90;

        const downBtn = document.createElement('button');
        downBtn.type = 'button';
        downBtn.className = 'btn btn-icon btn-secondary';
        downBtn.textContent = '−';
        downBtn.setAttribute('aria-label', 'Decrease target temperature');
        downBtn.addEventListener('click', async () => {
          const next = Math.max(minTemp, targetTemp - 1);
          try {
            await ctx.ha.callService(
              'climate',
              'set_temperature',
              { entity_id: entity.entity_id, temperature: next },
              { attributes: { temperature: next } }
            );
            ctx.notify(`${entity.friendly_name}: ${next}°`, 'success');
          } catch (err) {
            ctx.notify(`Climate error: ${err.message}`, 'error');
          }
        });

        const upBtn = document.createElement('button');
        upBtn.type = 'button';
        upBtn.className = 'btn btn-icon btn-secondary';
        upBtn.textContent = '+';
        upBtn.setAttribute('aria-label', 'Increase target temperature');
        upBtn.addEventListener('click', async () => {
          const next = Math.min(maxTemp, targetTemp + 1);
          try {
            await ctx.ha.callService(
              'climate',
              'set_temperature',
              { entity_id: entity.entity_id, temperature: next },
              { attributes: { temperature: next } }
            );
            ctx.notify(`${entity.friendly_name}: ${next}°`, 'success');
          } catch (err) {
            ctx.notify(`Climate error: ${err.message}`, 'error');
          }
        });

        controls.append(downBtn, upBtn);
      }

      card.append(top, temps, controls);

      const modes = entity.attributes?.hvac_modes;
      if (Array.isArray(modes) && modes.length > 0) {
        const modeRow = document.createElement('div');
        modeRow.className = 'climate-modes';
        for (const mode of modes) {
          const btn = document.createElement('button');
          btn.type = 'button';
          btn.className = `btn btn-sm ${entity.state === mode ? 'is-active' : 'btn-secondary'}`;
          btn.textContent = String(mode);
          btn.addEventListener('click', async () => {
            try {
              await ctx.ha.callService(
                'climate',
                'set_hvac_mode',
                { entity_id: entity.entity_id, hvac_mode: mode },
                { state: String(mode) }
              );
              ctx.notify(`${entity.friendly_name}: ${mode}`, 'success');
            } catch (err) {
              ctx.notify(`Climate mode error: ${err.message}`, 'error');
            }
          });
          modeRow.appendChild(btn);
        }
        card.appendChild(modeRow);
      }

      return card;
    }

    function renderEditor(allSensors, hiddenSet, sensorOrder) {
      const hiddenCount = allSensors.filter((s) => hiddenSet.has(s.entity_id)).length;
      hiddenCountLabel.textContent =
        hiddenCount > 0
          ? `${hiddenCount} hidden · Drag rows to reorder`
          : 'Drag rows to reorder or toggle visibility per device.';
      showAllBtn.hidden = hiddenCount === 0;

      const sortedVisible = sortSensorsWithOrder(
        allSensors.filter((s) => !hiddenSet.has(s.entity_id)),
        sensorOrder
      );
      const sortedHidden = sortSensorsWithOrder(
        allSensors.filter((s) => hiddenSet.has(s.entity_id)),
        sensorOrder
      );
      const combined = [...sortedVisible, ...sortedHidden];
      const filtered = combined.filter((s) => matchesSearch(s, editorSearch));
      currentEditorSensorIds = filtered.map((s) => s.entity_id);

      const prevScroll = editorListEl.scrollTop;
      editorListEl.replaceChildren();

      if (filtered.length === 0) {
        const empty = document.createElement('div');
        empty.className = 'empty-state';
        empty.textContent = editorSearch ? 'No matching sensors.' : 'No sensors found.';
        editorListEl.appendChild(empty);
        return;
      }

      for (const s of filtered) {
        const isHidden = hiddenSet.has(s.entity_id);
        const row = document.createElement('div');
        row.className = `ha-sensor-edit-row${isHidden ? ' is-hidden-sensor' : ''}`;
        row.dataset.dragId = s.entity_id;

        const grip = document.createElement('span');
        grip.className = 'drag-handle';
        grip.title = 'Drag to reorder sensor';
        grip.setAttribute('aria-hidden', 'true');
        grip.textContent = '⋮⋮';

        const meta = document.createElement('div');
        meta.className = 'plug-meta';
        const nameEl = document.createElement('div');
        nameEl.className = 'plug-name';
        nameEl.textContent = s.friendly_name || s.entity_id;
        const valEl = document.createElement('div');
        valEl.className = 'plug-host';
        valEl.textContent = `${formatSensorValue(s)} · ${s.entity_id}`;
        meta.append(nameEl, valEl);

        const toggleBtn = document.createElement('button');
        toggleBtn.type = 'button';
        toggleBtn.className = `btn btn-sm ${isHidden ? 'btn-secondary' : 'btn-success'}`;
        toggleBtn.textContent = isHidden ? 'Hidden' : 'Visible';
        toggleBtn.setAttribute('aria-pressed', String(!isHidden));
        toggleBtn.addEventListener('click', () => {
          ctx.toggleHiddenHaSensor?.(s.entity_id);
        });

        row.append(grip, meta, toggleBtn);
        editorListEl.appendChild(row);
      }

      if (prevScroll > 0) {
        editorListEl.scrollTop = prevScroll;
      }
    }

    function render() {
      const { entities, loaded, error, configured } = ctx.ha;

      editBtn.textContent = isEditing ? 'Done' : 'Edit';
      editBtn.classList.toggle('is-active', isEditing);
      editBtn.setAttribute('aria-pressed', String(isEditing));

      if (!configured) {
        countBadge.textContent = '0';
        editBtn.hidden = true;
        filterRow.hidden = true;
        editorContainer.hidden = true;
        bodyEl.hidden = false;
        bodyEl.replaceChildren();
        const empty = document.createElement('div');
        empty.className = 'empty-state';
        empty.textContent = 'Home Assistant is not configured in settings.json.';
        bodyEl.appendChild(empty);
        return;
      }

      if (error && !loaded) {
        countBadge.textContent = 'Offline';
        editBtn.hidden = true;
        filterRow.hidden = true;
        editorContainer.hidden = true;
        bodyEl.hidden = false;
        bodyEl.replaceChildren();
        const empty = document.createElement('div');
        empty.className = 'empty-state';
        empty.textContent = `Home Assistant unavailable: ${error}`;
        bodyEl.appendChild(empty);
        return;
      }

      if (!loaded) {
        countBadge.textContent = '0';
        editBtn.hidden = true;
        filterRow.hidden = true;
        editorContainer.hidden = true;
        bodyEl.hidden = false;
        bodyEl.replaceChildren();
        const loading = document.createElement('div');
        loading.className = 'empty-state';
        loading.textContent = 'Loading climate & sensors...';
        bodyEl.appendChild(loading);
        return;
      }

      const climates = entities.filter((e) => e.domain === 'climate');
      const availableSensors = entities.filter(
        (e) =>
          SENSOR_DOMAINS.has(e.domain)
          && (e.state !== 'unavailable' || Boolean(filterText) || isEditing)
      );
      const hiddenSet = new Set(ctx.getHiddenHaSensors?.() || []);
      const sensorOrder = ctx.getHaSensorOrder?.() || [];

      editBtn.hidden = availableSensors.length === 0;

      const visibleSensors = sortSensorsWithOrder(
        availableSensors.filter((s) => !hiddenSet.has(s.entity_id)),
        sensorOrder
      );

      const totalCount = climates.length + availableSensors.length;
      const shownTotal = climates.length + visibleSensors.length;
      countBadge.textContent =
        shownTotal === totalCount ? String(totalCount) : `${shownTotal}/${totalCount}`;

      if (isEditing) {
        filterRow.hidden = true;
        bodyEl.hidden = true;
        editorContainer.hidden = false;
        renderEditor(availableSensors, hiddenSet, sensorOrder);
        return;
      }

      editorContainer.hidden = true;
      bodyEl.hidden = false;
      filterRow.hidden = visibleSensors.length <= 6;

      const prevGridScroll = bodyEl.querySelector('.sensor-grid')?.scrollTop ?? 0;
      bodyEl.replaceChildren();

      for (const c of climates) {
        bodyEl.appendChild(renderClimateCard(c));
      }

      const filteredSensors = visibleSensors.filter((s) => matchesSearch(s, filterText));
      currentVisibleSensorIds = filteredSensors.map((s) => s.entity_id);

      if (climates.length === 0 && filteredSensors.length === 0) {
        const empty = document.createElement('div');
        empty.className = 'empty-state';
        if (filterText) {
          empty.textContent = 'No matching sensors.';
        } else if (availableSensors.length > 0 && visibleSensors.length === 0) {
          const msg = document.createElement('div');
          msg.textContent = 'All sensors are hidden on this device.';
          const manageBtn = document.createElement('button');
          manageBtn.type = 'button';
          manageBtn.className = 'btn btn-primary ha-show-all-btn';
          manageBtn.textContent = 'Manage Sensors';
          manageBtn.addEventListener('click', () => {
            isEditing = true;
            render();
          });
          empty.append(msg, manageBtn);
        } else {
          empty.textContent = 'No climate devices or sensors found.';
        }
        bodyEl.appendChild(empty);
        return;
      }

      if (filteredSensors.length > 0) {
        const sensorGrid = document.createElement('div');
        sensorGrid.className = 'sensor-grid';

        for (const s of filteredSensors) {
          const tile = document.createElement('div');
          tile.className = 'sensor-tile is-draggable';
          tile.dataset.dragId = s.entity_id;

          const label = document.createElement('div');
          label.className = 'sensor-label';
          label.textContent = s.friendly_name || s.entity_id;

          const val = document.createElement('div');
          val.className = 'sensor-value';
          val.textContent = formatSensorValue(s);

          tile.append(label, val);
          sensorGrid.appendChild(tile);
        }

        bodyEl.appendChild(sensorGrid);
        if (prevGridScroll > 0) {
          sensorGrid.scrollTop = prevGridScroll;
        }
      }
    }

    const gridDrag = enableDragReorder(bodyEl, {
      itemSelector: '.sensor-tile[data-drag-id]',
      orientation: 'grid',
      getId: (el) => el.dataset.dragId,
      onReorder: (fromId, toId, placeAfter) => {
        ctx.reorderHaSensor?.(fromId, toId, placeAfter, currentVisibleSensorIds);
      },
    });

    const editorDrag = enableDragReorder(editorListEl, {
      itemSelector: '.ha-sensor-edit-row[data-drag-id]',
      orientation: 'vertical',
      ignoreSelector: 'button, input, select, textarea',
      getId: (el) => el.dataset.dragId,
      onReorder: (fromId, toId, placeAfter) => {
        ctx.reorderHaSensor?.(fromId, toId, placeAfter, currentEditorSensorIds);
      },
    });

    const onUpdated = () => render();
    ctx.events.addEventListener('ha-updated', onUpdated);
    ctx.events.addEventListener('ha-sensors-changed', onUpdated);
    render();

    return {
      refresh() {
        return ctx.ha.refresh();
      },
      destroy() {
        gridDrag.destroy();
        editorDrag.destroy();
        ctx.events.removeEventListener('ha-updated', onUpdated);
        ctx.events.removeEventListener('ha-sensors-changed', onUpdated);
      },
    };
  },
};
