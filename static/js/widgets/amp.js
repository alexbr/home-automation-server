export const ampWidget = {
  id: 'amp',
  title: 'Amplifier',
  description: 'Power, volume, mute, and input selection',

  mount(container, ctx) {
    let amps = ctx.config.systems?.amp?.amps || [];
    let selectedHost = amps[0]?.host || '';
    let destroyed = false;

    const header = document.createElement('div');
    header.className = 'widget-header';
    const titleGroup = document.createElement('div');
    titleGroup.className = 'widget-title-group';
    const titleEl = document.createElement('h2');
    titleEl.className = 'widget-title';
    titleEl.textContent = 'Amplifier';
    const hostBadge = document.createElement('span');
    hostBadge.className = 'badge';
    titleGroup.append(titleEl, hostBadge);
    header.appendChild(titleGroup);

    const ampSelect = document.createElement('select');
    ampSelect.className = 'select-input';
    ampSelect.hidden = true;
    ampSelect.setAttribute('aria-label', 'Select amplifier');
    ampSelect.addEventListener('change', () => {
      selectedHost = ampSelect.value;
      hostBadge.textContent = selectedHost || 'Not configured';
    });

    const emptyNotice = document.createElement('div');
    emptyNotice.className = 'empty-state';
    emptyNotice.textContent = 'No amplifier configured in settings.json.';

    const grid = document.createElement('div');
    grid.className = 'amp-grid';

    const commands = [
      { cmd: 'pwron', label: 'Power On', cls: 'btn-success' },
      { cmd: 'pwroff', label: 'Power Off', cls: 'btn-danger' },
      { cmd: 'voldown', label: 'Vol −', cls: 'btn-secondary', amount: 5 },
      { cmd: 'volup', label: 'Vol +', cls: 'btn-secondary', amount: 5 },
      { cmd: 'mute', label: 'Mute / Unmute', cls: 'btn-secondary' },
      { cmd: 'bal', label: 'Balance', cls: 'btn-secondary' },
      { cmd: 'phono', label: 'Phono', cls: 'btn-secondary' },
    ];

    for (const item of commands) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `btn amp-btn ${item.cls}`;
      btn.textContent = item.label;
      btn.addEventListener('click', async () => {
        btn.disabled = true;
        try {
          await ctx.api.amp.sendCommand(item.cmd, {
            amount: item.amount,
            host: selectedHost || undefined,
          });
          ctx.notify(`Amp: ${item.label}`, 'success');
        } catch (err) {
          ctx.notify(`Amp error: ${err.message}`, 'error');
        } finally {
          btn.disabled = false;
        }
      });
      grid.appendChild(btn);
    }

    container.append(header, ampSelect, emptyNotice, grid);

    function render() {
      const configured = amps.length > 0 || Boolean(selectedHost);
      emptyNotice.hidden = configured;
      grid.hidden = !configured;

      ampSelect.replaceChildren();
      if (amps.length > 1) {
        ampSelect.hidden = false;
        for (const a of amps) {
          const opt = document.createElement('option');
          opt.value = a.host;
          opt.textContent = `${a.room} (${a.host})`;
          if (a.host === selectedHost) {
            opt.selected = true;
          }
          ampSelect.appendChild(opt);
        }
      } else {
        ampSelect.hidden = true;
      }

      const active = amps.find((a) => a.host === selectedHost) || amps[0];
      hostBadge.textContent = active ? active.room || active.host : 'Unconfigured';
    }

    async function refresh() {
      try {
        const info = await ctx.api.amp.getInfo();
        if (destroyed) {
          return;
        }
        if (Array.isArray(info.amps)) {
          amps = info.amps;
        }
        if (!selectedHost) {
          selectedHost = info.host || amps[0]?.host || '';
        }
        render();
      } catch (err) {
        if (!destroyed) {
          hostBadge.textContent = 'Error';
          ctx.notify(`Amp status failed: ${err.message}`, 'error');
        }
      }
    }

    render();
    refresh();

    return {
      refresh,
      destroy() {
        destroyed = true;
      },
    };
  },
};
