const SENSOR_DOMAINS = new Set(['sensor', 'binary_sensor']);

export const haClimateWidget = {
  id: 'ha-climate',
  title: 'Climate & Sensors',
  description: 'Thermostats and Home Assistant sensor readouts',

  mount(container, ctx) {
    let filterText = '';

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

    const refreshBtn = document.createElement('button');
    refreshBtn.type = 'button';
    refreshBtn.className = 'btn btn-sm btn-secondary';
    refreshBtn.textContent = 'Reload';
    refreshBtn.addEventListener('click', () => ctx.ha.refresh());

    header.append(titleGroup, refreshBtn);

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
    container.append(header, filterRow, bodyEl);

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
            await ctx.ha.callService('climate', 'set_temperature', {
              entity_id: entity.entity_id,
              temperature: next,
            });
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
            await ctx.ha.callService('climate', 'set_temperature', {
              entity_id: entity.entity_id,
              temperature: next,
            });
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
              await ctx.ha.callService('climate', 'set_hvac_mode', {
                entity_id: entity.entity_id,
                hvac_mode: mode,
              });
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

    function render() {
      const { entities, loaded, error, configured } = ctx.ha;
      bodyEl.replaceChildren();

      if (!configured) {
        countBadge.textContent = '0';
        filterRow.hidden = true;
        const empty = document.createElement('div');
        empty.className = 'empty-state';
        empty.textContent = 'Home Assistant is not configured in settings.json.';
        bodyEl.appendChild(empty);
        return;
      }

      if (error && !loaded) {
        countBadge.textContent = 'Offline';
        filterRow.hidden = true;
        const empty = document.createElement('div');
        empty.className = 'empty-state';
        empty.textContent = `Home Assistant unavailable: ${error}`;
        bodyEl.appendChild(empty);
        return;
      }

      const climates = entities.filter((e) => e.domain === 'climate');
      const sensors = entities.filter(
        (e) => SENSOR_DOMAINS.has(e.domain) && (e.state !== 'unavailable' || Boolean(filterText))
      );

      countBadge.textContent = String(climates.length + sensors.length);
      filterRow.hidden = sensors.length <= 6;

      if (!loaded) {
        const loading = document.createElement('div');
        loading.className = 'empty-state';
        loading.textContent = 'Loading climate & sensors...';
        bodyEl.appendChild(loading);
        return;
      }

      for (const c of climates) {
        bodyEl.appendChild(renderClimateCard(c));
      }

      const filteredSensors = sensors.filter((s) => {
        if (!filterText) {
          return true;
        }
        return (
          s.friendly_name.toLowerCase().includes(filterText)
          || s.entity_id.toLowerCase().includes(filterText)
        );
      });

      if (climates.length === 0 && filteredSensors.length === 0) {
        const empty = document.createElement('div');
        empty.className = 'empty-state';
        empty.textContent = filterText ? 'No matching sensors.' : 'No climate devices or sensors found.';
        bodyEl.appendChild(empty);
        return;
      }

      if (filteredSensors.length > 0) {
        const sensorGrid = document.createElement('div');
        sensorGrid.className = 'sensor-grid';

        for (const s of filteredSensors) {
          const tile = document.createElement('div');
          tile.className = 'sensor-tile';

          const label = document.createElement('div');
          label.className = 'sensor-label';
          label.textContent = s.friendly_name || s.entity_id;

          const val = document.createElement('div');
          val.className = 'sensor-value';
          const unit = s.attributes?.unit_of_measurement ? ` ${s.attributes.unit_of_measurement}` : '';
          val.textContent = `${s.state}${unit}`;

          tile.append(label, val);
          sensorGrid.appendChild(tile);
        }

        bodyEl.appendChild(sensorGrid);
      }
    }

    const onUpdated = () => render();
    ctx.events.addEventListener('ha-updated', onUpdated);
    render();

    return {
      refresh() {
        return ctx.ha.refresh();
      },
      destroy() {
        ctx.events.removeEventListener('ha-updated', onUpdated);
      },
    };
  },
};
