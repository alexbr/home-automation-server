function createMusicNoteSvg() {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '1.8');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('class', 'album-art-fallback');
  svg.setAttribute('aria-hidden', 'true');

  const ring = document.createElementNS(ns, 'circle');
  ring.setAttribute('cx', '12');
  ring.setAttribute('cy', '12');
  ring.setAttribute('r', '9');
  ring.setAttribute('opacity', '0.35');

  const path = document.createElementNS(ns, 'path');
  path.setAttribute('d', 'M10 15V8l6-1.5V13.5');
  const c1 = document.createElementNS(ns, 'circle');
  c1.setAttribute('cx', '8.2');
  c1.setAttribute('cy', '15.2');
  c1.setAttribute('r', '2.1');
  const c2 = document.createElementNS(ns, 'circle');
  c2.setAttribute('cx', '14.2');
  c2.setAttribute('cy', '13.7');
  c2.setAttribute('r', '2.1');

  svg.append(ring, path, c1, c2);
  return svg;
}

export const sonosPlayerWidget = {
  id: 'sonos-player',
  title: 'Sonos Control',
  description: 'Rooms, now playing, transport, volume, and grouping',

  mount(container, ctx) {
    let zones = [];
    let isDraggingVolume = false;
    let volumeDebounceTimer = null;
    let showGroups = false;
    let wasOffline = false;
    let destroyed = false;

    const header = document.createElement('div');
    header.className = 'widget-header';

    const titleGroup = document.createElement('div');
    titleGroup.className = 'widget-title-group';
    const titleEl = document.createElement('h2');
    titleEl.className = 'widget-title';
    titleEl.textContent = 'Sonos Control';
    const statusBadge = document.createElement('span');
    statusBadge.className = 'badge';
    statusBadge.textContent = 'Connecting...';
    titleGroup.append(titleEl, statusBadge);

    const groupToggleBtn = document.createElement('button');
    groupToggleBtn.type = 'button';
    groupToggleBtn.className = 'btn btn-sm btn-secondary';
    groupToggleBtn.textContent = 'Group Rooms';
    header.append(titleGroup, groupToggleBtn);

    const roomPillsEl = document.createElement('div');
    roomPillsEl.className = 'room-pills';

    // Now Playing
    const nowPlayingEl = document.createElement('div');
    nowPlayingEl.className = 'now-playing';

    const artWrap = document.createElement('div');
    artWrap.className = 'album-art-wrap';
    const artFallback = createMusicNoteSvg();
    const artImg = document.createElement('img');
    artImg.className = 'album-art-img';
    artImg.alt = '';
    artImg.hidden = true;

    const showArtPlaceholder = () => {
      artImg.hidden = true;
      artFallback.style.display = '';
    };

    const showArtImage = () => {
      if (artImg.naturalWidth > 0) {
        artImg.hidden = false;
        artFallback.style.display = 'none';
      } else {
        showArtPlaceholder();
      }
    };

    artImg.addEventListener('error', showArtPlaceholder);
    artImg.addEventListener('load', showArtImage);
    artWrap.append(artFallback, artImg);

    const metaEl = document.createElement('div');
    metaEl.className = 'track-meta';
    const trackTitleEl = document.createElement('div');
    trackTitleEl.className = 'track-title';
    trackTitleEl.textContent = 'Nothing Playing';
    const trackArtistEl = document.createElement('div');
    trackArtistEl.className = 'track-artist';
    trackArtistEl.textContent = 'Select a room or favorite';
    const trackAlbumEl = document.createElement('div');
    trackAlbumEl.className = 'track-album';
    metaEl.append(trackTitleEl, trackArtistEl, trackAlbumEl);
    nowPlayingEl.append(artWrap, metaEl);

    // Transport Row
    const transportRow = document.createElement('div');
    transportRow.className = 'transport-row';

    const prevBtn = document.createElement('button');
    prevBtn.type = 'button';
    prevBtn.className = 'btn btn-secondary transport-btn';
    prevBtn.textContent = 'Previous';

    const playPauseBtn = document.createElement('button');
    playPauseBtn.type = 'button';
    playPauseBtn.className = 'btn btn-primary transport-btn';
    playPauseBtn.textContent = 'Play';

    const nextBtn = document.createElement('button');
    nextBtn.type = 'button';
    nextBtn.className = 'btn btn-secondary transport-btn';
    nextBtn.textContent = 'Next';

    transportRow.append(prevBtn, playPauseBtn, nextBtn);

    // Modes Row
    const modeRow = document.createElement('div');
    modeRow.className = 'mode-row';

    const shuffleBtn = document.createElement('button');
    shuffleBtn.type = 'button';
    shuffleBtn.className = 'btn btn-sm btn-secondary';
    shuffleBtn.textContent = 'Shuffle';

    const repeatBtn = document.createElement('button');
    repeatBtn.type = 'button';
    repeatBtn.className = 'btn btn-sm btn-secondary';
    repeatBtn.textContent = 'Repeat';

    const muteBtn = document.createElement('button');
    muteBtn.type = 'button';
    muteBtn.className = 'btn btn-sm btn-secondary';
    muteBtn.textContent = 'Mute';

    modeRow.append(shuffleBtn, repeatBtn, muteBtn);

    // Volume Row
    const volumeRow = document.createElement('div');
    volumeRow.className = 'volume-row';

    const volDownBtn = document.createElement('button');
    volDownBtn.type = 'button';
    volDownBtn.className = 'btn btn-icon btn-secondary';
    volDownBtn.textContent = '−5';
    volDownBtn.setAttribute('aria-label', 'Volume down 5');

    const volumeSlider = document.createElement('input');
    volumeSlider.type = 'range';
    volumeSlider.min = '0';
    volumeSlider.max = '100';
    volumeSlider.value = '0';
    volumeSlider.className = 'volume-slider';
    volumeSlider.setAttribute('aria-label', 'Room volume');

    const volUpBtn = document.createElement('button');
    volUpBtn.type = 'button';
    volUpBtn.className = 'btn btn-icon btn-secondary';
    volUpBtn.textContent = '+5';
    volUpBtn.setAttribute('aria-label', 'Volume up 5');

    const volumeValEl = document.createElement('span');
    volumeValEl.className = 'volume-value';
    volumeValEl.textContent = '0%';

    volumeRow.append(volDownBtn, volumeSlider, volUpBtn, volumeValEl);

    // Group Rooms Drawer
    const groupPanel = document.createElement('div');
    groupPanel.className = 'group-panel';
    groupPanel.hidden = true;

    const emptyNotice = document.createElement('div');
    emptyNotice.className = 'empty-state';
    emptyNotice.textContent = 'No Sonos rooms discovered yet.';
    emptyNotice.hidden = true;

    container.append(
      header,
      emptyNotice,
      roomPillsEl,
      nowPlayingEl,
      transportRow,
      modeRow,
      volumeRow,
      groupPanel
    );

    const getActiveZone = () => {
      const selected = ctx.getSelectedRoom();
      if (selected) {
        const match = zones.find(
          (z) =>
            z.coordinator.roomName.toLowerCase() === selected.toLowerCase()
            || z.members.some((m) => m.roomName.toLowerCase() === selected.toLowerCase())
        );
        if (match) {
          return match;
        }
      }
      return zones[0] || null;
    };

    const getTargetRoom = () => {
      const zone = getActiveZone();
      return zone ? zone.coordinator.roomName : ctx.getSelectedRoom();
    };

    const runSonosAction = async (fn, successMsg) => {
      const room = getTargetRoom();
      if (!room) {
        ctx.notify('No Sonos room selected', 'error');
        return;
      }
      try {
        await fn(room);
        if (successMsg) {
          ctx.notify(successMsg, 'success');
        }
        await refresh();
      } catch (err) {
        ctx.notify(`Sonos error: ${err.message}`, 'error');
      }
    };

    groupToggleBtn.addEventListener('click', () => {
      showGroups = !showGroups;
      groupPanel.hidden = !showGroups;
      groupToggleBtn.classList.toggle('is-active', showGroups);
      renderGroupPanel();
    });

    prevBtn.addEventListener('click', () => runSonosAction((r) => ctx.api.sonos.previous(r)));
    playPauseBtn.addEventListener('click', () => runSonosAction((r) => ctx.api.sonos.playPause(r)));
    nextBtn.addEventListener('click', () => runSonosAction((r) => ctx.api.sonos.next(r)));

    shuffleBtn.addEventListener('click', () => {
      const zone = getActiveZone();
      const nextState = !(zone?.coordinator?.playMode?.shuffle);
      runSonosAction((r) => ctx.api.sonos.setShuffle(r, nextState));
    });

    repeatBtn.addEventListener('click', () => {
      const zone = getActiveZone();
      const currentRepeat = zone?.coordinator?.playMode?.repeat;
      const nextState = !(currentRepeat && currentRepeat !== 'none' && currentRepeat !== false);
      runSonosAction((r) => ctx.api.sonos.setRepeat(r, nextState));
    });

    muteBtn.addEventListener('click', () => {
      runSonosAction((r) => ctx.api.sonos.toggleMute(r));
    });

    volDownBtn.addEventListener('click', () => {
      runSonosAction((r) => ctx.api.sonos.setVolume(r, '-5'));
    });

    volUpBtn.addEventListener('click', () => {
      runSonosAction((r) => ctx.api.sonos.setVolume(r, '+5'));
    });

    const commitVolume = (val) => {
      const room = getTargetRoom();
      if (!room) {
        return;
      }
      ctx.api.sonos
        .setVolume(room, val)
        .then(() => refresh())
        .catch((err) => ctx.notify(`Volume error: ${err.message}`, 'error'));
    };

    volumeSlider.addEventListener('pointerdown', () => {
      isDraggingVolume = true;
    });

    volumeSlider.addEventListener('input', () => {
      isDraggingVolume = true;
      volumeValEl.textContent = `${volumeSlider.value}%`;
      if (volumeDebounceTimer) {
        clearTimeout(volumeDebounceTimer);
      }
      volumeDebounceTimer = setTimeout(() => {
        commitVolume(volumeSlider.value);
      }, 180);
    });

    const endDrag = () => {
      if (!isDraggingVolume) {
        return;
      }
      isDraggingVolume = false;
      if (volumeDebounceTimer) {
        clearTimeout(volumeDebounceTimer);
        volumeDebounceTimer = null;
      }
      commitVolume(volumeSlider.value);
    };

    volumeSlider.addEventListener('pointerup', endDrag);
    volumeSlider.addEventListener('change', endDrag);

    function renderGroupPanel() {
      groupPanel.replaceChildren();
      if (!showGroups) {
        return;
      }

      const activeZone = getActiveZone();
      if (!activeZone) {
        return;
      }

      const label = document.createElement('div');
      label.className = 'customize-item-desc';
      label.textContent = `Join other rooms into "${activeZone.coordinator.roomName}" or ungroup members:`;
      groupPanel.appendChild(label);

      const grid = document.createElement('div');
      grid.className = 'group-grid';

      const activeMemberIds = new Set(activeZone.members.map((m) => m.uuid));

      for (const z of zones) {
        for (const member of z.members) {
          if (member.uuid === activeZone.coordinator.uuid) {
            continue;
          }
          const inGroup = activeMemberIds.has(member.uuid);
          const btn = document.createElement('button');
          btn.type = 'button';
          btn.className = `btn btn-sm ${inGroup ? 'is-active' : 'btn-secondary'}`;
          btn.textContent = inGroup ? `${member.roomName} (Grouped · Tap to ungroup)` : `Join ${member.roomName}`;
          btn.addEventListener('click', async () => {
            try {
              if (inGroup) {
                await ctx.api.sonos.isolateRoom(member.roomName);
                ctx.notify(`Ungrouped ${member.roomName}`, 'success');
              } else {
                await ctx.api.sonos.joinRoom(member.roomName, activeZone.coordinator.roomName);
                ctx.notify(`Joined ${member.roomName} to ${activeZone.coordinator.roomName}`, 'success');
              }
              await refresh();
            } catch (err) {
              ctx.notify(`Grouping error: ${err.message}`, 'error');
            }
          });
          grid.appendChild(btn);
        }
      }

      if (grid.childElementCount === 0) {
        const lone = document.createElement('div');
        lone.className = 'customize-item-desc';
        lone.textContent = 'No other Sonos rooms available to group.';
        groupPanel.appendChild(lone);
      } else {
        groupPanel.appendChild(grid);
      }
    }

    function render() {
      const hasZones = zones.length > 0;
      emptyNotice.hidden = hasZones;
      roomPillsEl.hidden = !hasZones;
      nowPlayingEl.hidden = !hasZones;
      transportRow.hidden = !hasZones;
      modeRow.hidden = !hasZones;
      volumeRow.hidden = !hasZones;

      if (!hasZones) {
        statusBadge.textContent = 'No zones';
        statusBadge.className = 'badge';
        return;
      }

      const activeZone = getActiveZone();
      if (activeZone && activeZone.coordinator.roomName !== ctx.getSelectedRoom()) {
        ctx.setSelectedRoom(activeZone.coordinator.roomName);
      }

      // Room pills
      roomPillsEl.replaceChildren();
      for (const zone of zones) {
        const coord = zone.coordinator;
        const isPlaying = coord.state?.playbackState === 'PLAYING';
        const isSelected = activeZone && zone.uuid === activeZone.uuid;

        const pill = document.createElement('button');
        pill.type = 'button';
        pill.className = `room-pill${isSelected ? ' is-selected' : ''}`;

        const dot = document.createElement('span');
        dot.className = `playing-indicator${isPlaying ? ' is-playing' : ''}`;

        const text = document.createElement('span');
        const extraMembers = zone.members.length - 1;
        text.textContent = extraMembers > 0 ? `${coord.roomName} +${extraMembers}` : coord.roomName;

        pill.append(dot, text);
        pill.addEventListener('click', () => {
          ctx.setSelectedRoom(coord.roomName);
          render();
        });
        roomPillsEl.appendChild(pill);
      }

      if (!activeZone) {
        return;
      }

      const coord = activeZone.coordinator;
      const state = coord.state || {};
      const track = state.currentTrack || {};
      const isPlaying = state.playbackState === 'PLAYING';

      statusBadge.textContent = state.playbackState || 'STOPPED';
      statusBadge.className = `badge ${isPlaying ? 'badge-success' : ''}`;

      trackTitleEl.textContent = track.title || 'Nothing Playing';
      trackArtistEl.textContent = track.artist || 'Ready for playback';
      trackAlbumEl.textContent = track.album || '';

      const rawArt = track.albumArtUri || track.absoluteAlbumArtUri || '';
      const resolvedArt = ctx.api.sonos.artUrl(coord.roomName, rawArt);
      if (resolvedArt) {
        if (artImg.dataset.src !== resolvedArt) {
          showArtPlaceholder();
          artImg.dataset.src = resolvedArt;
          artImg.src = resolvedArt;
        }
      } else {
        artImg.removeAttribute('src');
        artImg.dataset.src = '';
        showArtPlaceholder();
      }

      playPauseBtn.textContent = isPlaying ? 'Pause' : 'Play';

      const playMode = coord.playMode || {};
      shuffleBtn.classList.toggle('is-active', Boolean(playMode.shuffle));
      const repeatOn = Boolean(playMode.repeat && playMode.repeat !== 'none' && playMode.repeat !== false);
      repeatBtn.classList.toggle('is-active', repeatOn);
      muteBtn.classList.toggle('is-active', Boolean(state.mute));
      muteBtn.textContent = state.mute ? 'Unmute' : 'Mute';

      if (!isDraggingVolume) {
        const vol = Number.isFinite(Number(state.volume)) ? Number(state.volume) : 0;
        volumeSlider.value = String(vol);
        volumeValEl.textContent = `${vol}%`;
      }

      renderGroupPanel();
    }

    async function refresh() {
      try {
        const nextZones = await ctx.api.sonos.getZones();
        if (destroyed) {
          return;
        }
        wasOffline = false;
        zones = Array.isArray(nextZones) ? nextZones : [];
        render();
        ctx.setServerStatus(true);
      } catch (err) {
        if (destroyed) {
          return;
        }
        statusBadge.textContent = 'Offline';
        statusBadge.className = 'badge';
        ctx.setServerStatus(false);
        if (!wasOffline) {
          wasOffline = true;
          ctx.notify(`Sonos refresh failed: ${err.message}`, 'error');
        }
      }
    }

    const onRoomChanged = () => render();
    ctx.events.addEventListener('room-changed', onRoomChanged);

    refresh();

    return {
      refresh,
      destroy() {
        destroyed = true;
        ctx.events.removeEventListener('room-changed', onRoomChanged);
        if (volumeDebounceTimer) {
          clearTimeout(volumeDebounceTimer);
        }
      },
    };
  },
};
