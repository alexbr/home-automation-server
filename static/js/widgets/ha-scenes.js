const SCENE_DOMAINS = new Set(['scene', 'script']);

export const haScenesWidget = {
  id: 'ha-scenes',
  title: 'Scenes & Scripts',
  description: 'One-tap Home Assistant scenes and scripts',

  mount(container, ctx) {
    let filterText = '';

    const header = document.createElement('div');
    header.className = 'widget-header';
    const titleGroup = document.createElement('div');
    titleGroup.className = 'widget-title-group';
    const titleEl = document.createElement('h2');
    titleEl.className = 'widget-title';
    titleEl.textContent = 'Scenes & Scripts';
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
    filterInput.placeholder = 'Filter scenes and scripts...';
    filterInput.addEventListener('input', () => {
      filterText = filterInput.value.trim().toLowerCase();
      render();
    });
    filterRow.appendChild(filterInput);

    const bodyEl = document.createElement('div');
    container.append(header, filterRow, bodyEl);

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

      const items = entities.filter((e) => SCENE_DOMAINS.has(e.domain));
      countBadge.textContent = String(items.length);
      filterRow.hidden = items.length <= 6;

      if (!loaded) {
        const loading = document.createElement('div');
        loading.className = 'empty-state';
        loading.textContent = 'Loading scenes & scripts...';
        bodyEl.appendChild(loading);
        return;
      }

      const filtered = items.filter((e) => {
        if (!filterText) {
          return true;
        }
        return (
          e.friendly_name.toLowerCase().includes(filterText)
          || e.entity_id.toLowerCase().includes(filterText)
        );
      });

      if (filtered.length === 0) {
        const empty = document.createElement('div');
        empty.className = 'empty-state';
        empty.textContent = filterText ? 'No matching scenes or scripts.' : 'No scenes or scripts found.';
        bodyEl.appendChild(empty);
        return;
      }

      const grid = document.createElement('div');
      grid.className = 'media-grid';

      for (const item of filtered) {
        const tile = document.createElement('button');
        tile.type = 'button';
        tile.className = 'media-tile';

        const titleSpan = document.createElement('span');
        titleSpan.className = 'media-tile-title';
        titleSpan.textContent = item.friendly_name || item.entity_id;

        const domainTag = document.createElement('span');
        domainTag.className = 'plug-host';
        domainTag.textContent = item.domain === 'scene' ? 'Scene' : 'Script';

        tile.append(titleSpan, domainTag);
        tile.addEventListener('click', async () => {
          tile.disabled = true;
          try {
            await ctx.ha.callService(item.domain, 'turn_on', { entity_id: item.entity_id });
            ctx.notify(`Activated ${item.friendly_name}`, 'success');
          } catch (err) {
            ctx.notify(`Scene error: ${err.message}`, 'error');
          } finally {
            tile.disabled = false;
          }
        });
        grid.appendChild(tile);
      }

      bodyEl.appendChild(grid);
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
