export const hs100Widget = {
  id: 'hs100',
  title: 'Smart Plugs (HS100)',
  description: 'TP-Link plugs (hide once migrated to Home Assistant)',

  mount(container, ctx) {
    let plugsData = {};
    let destroyed = false;

    const header = document.createElement('div');
    header.className = 'widget-header';
    const titleGroup = document.createElement('div');
    titleGroup.className = 'widget-title-group';
    const titleEl = document.createElement('h2');
    titleEl.className = 'widget-title';
    titleEl.textContent = 'Smart Plugs';
    const countBadge = document.createElement('span');
    countBadge.className = 'badge';
    countBadge.textContent = '0';
    titleGroup.append(titleEl, countBadge);

    const refreshBtn = document.createElement('button');
    refreshBtn.type = 'button';
    refreshBtn.className = 'btn btn-sm btn-secondary';
    refreshBtn.textContent = 'Scan';
    refreshBtn.addEventListener('click', () => refresh());

    header.append(titleGroup, refreshBtn);

    const listEl = document.createElement('div');
    listEl.className = 'plug-list';

    container.append(header, listEl);

    function render() {
      const entries = Object.values(plugsData || {});
      countBadge.textContent = String(entries.length);
      listEl.replaceChildren();

      if (entries.length === 0) {
        const empty = document.createElement('div');
        empty.className = 'empty-state';
        empty.textContent = 'No TP-Link HS100 plugs discovered.';
        listEl.appendChild(empty);
        return;
      }

      for (const plug of entries) {
        const row = document.createElement('div');
        row.className = 'plug-row';

        const meta = document.createElement('div');
        meta.className = 'plug-meta';
        const nameEl = document.createElement('div');
        nameEl.className = 'plug-name';
        nameEl.textContent = plug.name || 'Unnamed Plug';
        const hostEl = document.createElement('div');
        hostEl.className = 'plug-host';
        hostEl.textContent = plug.host || '';
        meta.append(nameEl, hostEl);

        const isOn = Boolean(plug.state);
        const toggleBtn = document.createElement('button');
        toggleBtn.type = 'button';
        toggleBtn.className = `plug-toggle ${isOn ? 'is-on' : 'is-off'}`;
        toggleBtn.textContent = plug.state === undefined ? 'Unknown' : isOn ? 'ON' : 'OFF';
        toggleBtn.setAttribute('aria-pressed', String(isOn));

        toggleBtn.addEventListener('click', async () => {
          const nextState = !isOn;
          toggleBtn.disabled = true;
          toggleBtn.textContent = '...';
          try {
            const res = await ctx.api.hs100.setState(plug.name, nextState);
            plug.state = res?.result?.state ?? nextState;
            ctx.notify(`${plug.name}: ${plug.state ? 'ON' : 'OFF'}`, 'success');
            render();
          } catch (err) {
            ctx.notify(`Plug error (${plug.name}): ${err.message}`, 'error');
            render();
          }
        });

        row.append(meta, toggleBtn);
        listEl.appendChild(row);
      }
    }

    async function refresh() {
      try {
        const res = await ctx.api.hs100.getInfo();
        if (destroyed) {
          return;
        }
        plugsData = res?.result && typeof res.result === 'object' ? res.result : {};
        render();
      } catch (err) {
        if (!destroyed) {
          listEl.replaceChildren();
          const errDiv = document.createElement('div');
          errDiv.className = 'empty-state';
          errDiv.textContent = `Smart plugs unavailable: ${err.message}`;
          listEl.appendChild(errDiv);
        }
      }
    }

    refresh();

    return {
      refresh,
      destroy() {
        destroyed = true;
      },
    };
  },
};
