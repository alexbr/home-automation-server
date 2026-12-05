const CONTROL_DOMAINS = new Set(['light', 'switch', 'fan', 'input_boolean', 'lock', 'cover']);

export const haControlsWidget = {
  id: 'ha-controls',
  title: 'Lights & Switches',
  description: 'Home Assistant lights, switches, fans, locks, and covers',

  mount(container, ctx) {
    let filterText = '';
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
    listEl.className = 'plug-list';

    container.append(header, filterRow, listEl);

    const invoke = async (domain, service, payload, label) => {
      try {
        await ctx.ha.callService(domain, service, payload);
        if (label) {
          ctx.notify(label, 'success');
        }
      } catch (err) {
        ctx.notify(`Home Assistant error: ${err.message}`, 'error');
      }
    };

    function supportsBrightness(entity) {
      const modes = entity.attributes?.supported_color_modes;
      if (Array.isArray(modes)) {
        return modes.some((m) => m !== 'onoff');
      }
      return entity.attributes?.brightness !== undefined;
    }

    function renderEntityRow(entity) {
      const row = document.createElement('div');
      row.className = 'ha-control-item';

      const top = document.createElement('div');
      top.className = 'plug-row';

      const meta = document.createElement('div');
      meta.className = 'plug-meta';
      const nameEl = document.createElement('div');
      nameEl.className = 'plug-name';
      nameEl.textContent = entity.friendly_name || entity.entity_id;
      const subEl = document.createElement('div');
      subEl.className = 'plug-host';
      subEl.textContent = `${entity.domain} · ${entity.state}`;
      meta.append(nameEl, subEl);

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
          btn.disabled = true;
          await invoke(
            'lock',
            isLocked ? 'unlock' : 'lock',
            { entity_id: entity.entity_id },
            `${entity.friendly_name}: ${isLocked ? 'Unlocking' : 'Locking'}`
          );
        });
        top.append(meta, btn);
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
            btn.disabled = true;
            invoke('cover', action.svc, { entity_id: entity.entity_id }, `${entity.friendly_name}: ${action.label}`);
          });
          controls.appendChild(btn);
        }
        top.append(meta, controls);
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
        toggleBtn.disabled = true;
        toggleBtn.textContent = '...';
        await invoke(
          entity.domain,
          'toggle',
          { entity_id: entity.entity_id },
          `${entity.friendly_name}: ${isOn ? 'OFF' : 'ON'}`
        );
      });

      top.append(meta, toggleBtn);
      row.appendChild(top);

      if (entity.domain === 'light' && isOn && supportsBrightness(entity)) {
        const rawBrightness = Number(entity.attributes?.brightness);
        const initialPct = Number.isFinite(rawBrightness) ? Math.max(1, Math.round((rawBrightness / 255) * 100)) : 100;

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
          invoke('light', 'turn_on', { entity_id: entity.entity_id, brightness_pct: Number(pct) });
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
        filterRow.hidden = true;
        listEl.replaceChildren();
        const empty = document.createElement('div');
        empty.className = 'empty-state';
        empty.textContent = 'Home Assistant is not configured in settings.json.';
        listEl.appendChild(empty);
        return;
      }

      if (error && !loaded) {
        countBadge.textContent = 'Offline';
        filterRow.hidden = true;
        listEl.replaceChildren();
        const empty = document.createElement('div');
        empty.className = 'empty-state';
        empty.textContent = `Home Assistant unavailable: ${error}`;
        listEl.appendChild(empty);
        return;
      }

      const controls = entities.filter((e) => CONTROL_DOMAINS.has(e.domain));
      countBadge.textContent = String(controls.length);
      filterRow.hidden = controls.length <= 6;

      const filtered = controls.filter((e) => {
        if (!filterText) {
          return true;
        }
        return (
          e.friendly_name.toLowerCase().includes(filterText)
          || e.entity_id.toLowerCase().includes(filterText)
        );
      });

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
        empty.textContent = filterText ? 'No matching controls.' : 'No lights or switches found.';
        listEl.appendChild(empty);
        return;
      }

      for (const entity of filtered) {
        listEl.appendChild(renderEntityRow(entity));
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
        if (brightnessTimer) {
          clearTimeout(brightnessTimer);
        }
      },
    };
  },
};
