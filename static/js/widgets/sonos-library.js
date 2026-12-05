import { enableDragReorder } from '../drag-reorder.js';

function createTilePlaceholderSvg() {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '1.8');
  svg.setAttribute('aria-hidden', 'true');

  const path = document.createElementNS(ns, 'path');
  path.setAttribute('d', 'M9 18V5l12-2v13');
  const c1 = document.createElementNS(ns, 'circle');
  c1.setAttribute('cx', '6');
  c1.setAttribute('cy', '18');
  c1.setAttribute('r', '3');
  const c2 = document.createElementNS(ns, 'circle');
  c2.setAttribute('cx', '18');
  c2.setAttribute('cy', '16');
  c2.setAttribute('r', '3');

  svg.append(path, c1, c2);
  return svg;
}

export const sonosLibraryWidget = {
  id: 'sonos-library',
  title: 'Sonos Favorites & Media',
  description: 'One-tap favorites, playlists, presets, and music search',

  mount(container, ctx) {
    let activeTab = 'favorites';
    let filterText = '';
    let favorites = [];
    let playlists = [];
    let presets = [];
    let loaded = { favorites: false, playlists: false, presets: false };
    let currentFavoriteTitles = [];
    let searchType = 'song';
    let destroyed = false;

    const validServices = ctx.config.systems?.sonos?.validServices || ['spotify', 'apple', 'library'];
    let searchService = validServices[0] || 'spotify';

    const header = document.createElement('div');
    header.className = 'widget-header';
    const titleGroup = document.createElement('div');
    titleGroup.className = 'widget-title-group';
    const titleEl = document.createElement('h2');
    titleEl.className = 'widget-title';
    titleEl.textContent = 'Favorites & Media';
    const roomBadge = document.createElement('span');
    roomBadge.className = 'badge badge-accent';
    titleGroup.append(titleEl, roomBadge);

    const refreshBtn = document.createElement('button');
    refreshBtn.type = 'button';
    refreshBtn.className = 'btn btn-sm btn-secondary';
    refreshBtn.textContent = 'Reload';
    header.append(titleGroup, refreshBtn);

    // Tabs
    const tabsBar = document.createElement('div');
    tabsBar.className = 'tabs-bar';
    const tabDefs = [
      { id: 'favorites', label: 'Favorites' },
      { id: 'playlists', label: 'Playlists' },
      { id: 'presets', label: 'Presets' },
      { id: 'search', label: 'Search' },
    ];
    const tabButtons = new Map();
    for (const def of tabDefs) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'tab-btn';
      btn.textContent = def.label;
      btn.addEventListener('click', () => {
        activeTab = def.id;
        filterText = '';
        filterInput.value = '';
        ensureTabData();
        render();
      });
      tabsBar.appendChild(btn);
      tabButtons.set(def.id, btn);
    }

    // Filter Row
    const filterRow = document.createElement('div');
    filterRow.className = 'filter-row';
    const filterInput = document.createElement('input');
    filterInput.type = 'search';
    filterInput.className = 'text-input';
    filterInput.placeholder = 'Filter favorites...';
    filterInput.addEventListener('input', () => {
      filterText = filterInput.value.trim().toLowerCase();
      renderBody();
    });
    filterRow.appendChild(filterInput);

    // Body container
    const bodyEl = document.createElement('div');

    container.append(header, tabsBar, filterRow, bodyEl);

    const updateRoomBadge = () => {
      const room = ctx.getSelectedRoom();
      roomBadge.textContent = room ? `Room: ${room}` : 'No room';
    };

    const ensureTabData = async (force = false) => {
      try {
        if (activeTab === 'favorites' && (!loaded.favorites || force)) {
          const items = await ctx.api.sonos.getFavorites();
          if (destroyed) {
            return;
          }
          favorites = Array.isArray(items) ? items : [];
          loaded.favorites = true;
        } else if (activeTab === 'playlists' && (!loaded.playlists || force)) {
          const items = await ctx.api.sonos.getPlaylists();
          if (destroyed) {
            return;
          }
          playlists = Array.isArray(items) ? items : [];
          loaded.playlists = true;
        } else if (activeTab === 'presets' && (!loaded.presets || force)) {
          const items = await ctx.api.sonos.getPresets();
          if (destroyed) {
            return;
          }
          presets = Array.isArray(items) ? items : [];
          loaded.presets = true;
        }
        renderBody();
      } catch (err) {
        if (!destroyed) {
          bodyEl.replaceChildren();
          const errDiv = document.createElement('div');
          errDiv.className = 'empty-state';
          errDiv.textContent = `Could not load ${activeTab}: ${err.message}`;
          bodyEl.appendChild(errDiv);
        }
      }
    };

    refreshBtn.addEventListener('click', () => {
      ensureTabData(true);
    });

    function sortWithPinned(items, pinnedList) {
      if (!Array.isArray(pinnedList) || pinnedList.length === 0) {
        return items.map((item) => ({ item, pinned: false }));
      }

      const normalize = (str) =>
        String(str || '')
          .toLowerCase()
          .replace(/[-_]+/g, ' ')
          .replace(/\s+/g, ' ')
          .trim();

      const normPins = pinnedList.map((p) => normalize(p));
      const getLabel = (item) => (typeof item === 'string' ? item : item?.title || '');

      const exactMatchedPins = new Set();
      for (const item of items) {
        const normTitle = normalize(getLabel(item));
        normPins.forEach((normPin, idx) => {
          if (normPin && normTitle === normPin) {
            exactMatchedPins.add(idx);
          }
        });
      }

      const tagged = items.map((item, originalIndex) => {
        const normTitle = normalize(getLabel(item));
        let pinIndex = normPins.findIndex((normPin) => normPin && normTitle === normPin);
        if (pinIndex === -1) {
          pinIndex = normPins.findIndex(
            (normPin, idx) => !exactMatchedPins.has(idx) && normPin && normTitle.startsWith(normPin)
          );
        }
        return {
          item,
          pinned: pinIndex !== -1,
          pinIndex,
          originalIndex,
        };
      });

      tagged.sort((a, b) => {
        if (a.pinned && b.pinned) {
          if (a.pinIndex !== b.pinIndex) {
            return a.pinIndex - b.pinIndex;
          }
          return a.originalIndex - b.originalIndex;
        }
        if (a.pinned !== b.pinned) {
          return a.pinned ? -1 : 1;
        }
        return a.originalIndex - b.originalIndex;
      });

      return tagged;
    }

    function renderTileGrid(entries, emptyMsg, onSelect, gridOptions = {}) {
      const normalizedEntries = entries.map((entry) =>
        entry && typeof entry === 'object' && 'item' in entry && 'pinned' in entry
          ? entry
          : { item: entry, pinned: false }
      );

      const filtered = normalizedEntries.filter(({ item }) => {
        const label = typeof item === 'string' ? item : item?.title || '';
        return !filterText || label.toLowerCase().includes(filterText);
      });

      if (filtered.length === 0) {
        const empty = document.createElement('div');
        empty.className = 'empty-state';
        empty.textContent = filterText ? 'No matching items.' : emptyMsg;
        bodyEl.appendChild(empty);
        return;
      }

      const grid = document.createElement('div');
      grid.className = 'media-grid';
      const room = ctx.getSelectedRoom();

      for (const { item, pinned } of filtered) {
        const title = typeof item === 'string' ? item : item.title || 'Untitled';
        const tile = document.createElement('button');
        tile.type = 'button';
        tile.className = `media-tile${pinned ? ' is-pinned' : ''}${gridOptions.draggable ? ' is-draggable' : ''}`;
        if (gridOptions.draggable) {
          tile.dataset.dragId = title;
        }

        const row = document.createElement('div');
        row.className = 'media-tile-row';

        const rawArt = typeof item === 'object' && item ? item.albumArtUri : '';
        const artSrc = ctx.api.sonos.artUrl(room, rawArt);
        const placeholder = document.createElement('span');
        placeholder.className = 'media-tile-thumb-placeholder';
        placeholder.appendChild(createTilePlaceholderSvg());
        row.appendChild(placeholder);

        if (artSrc) {
          const img = document.createElement('img');
          img.className = 'media-tile-thumb';
          img.alt = '';
          img.hidden = true;
          img.addEventListener('load', () => {
            if (img.naturalWidth > 0) {
              img.hidden = false;
              placeholder.hidden = true;
            } else {
              img.remove();
            }
          });
          img.addEventListener('error', () => {
            img.remove();
          });
          img.src = artSrc;
          row.appendChild(img);
        }

        const span = document.createElement('span');
        span.className = 'media-tile-title';
        span.textContent = title;
        row.appendChild(span);

        if (pinned) {
          const pinBadge = document.createElement('span');
          pinBadge.className = 'pin-badge';
          pinBadge.textContent = '★';
          pinBadge.setAttribute('aria-label', 'Pinned');
          row.appendChild(pinBadge);
        }

        tile.appendChild(row);
        tile.addEventListener('click', () => onSelect(title));
        grid.appendChild(tile);
      }

      bodyEl.appendChild(grid);
    }

    function renderSearchForm() {
      const form = document.createElement('form');
      form.className = 'search-form';

      const optionsRow = document.createElement('div');
      optionsRow.className = 'search-options-row';

      const serviceSelect = document.createElement('select');
      serviceSelect.className = 'select-input';
      serviceSelect.setAttribute('aria-label', 'Music service');
      for (const svc of validServices) {
        const opt = document.createElement('option');
        opt.value = svc;
        opt.textContent = svc.charAt(0).toUpperCase() + svc.slice(1);
        if (svc === searchService) {
          opt.selected = true;
        }
        serviceSelect.appendChild(opt);
      }
      serviceSelect.addEventListener('change', () => {
        searchService = serviceSelect.value;
      });

      const typePills = document.createElement('div');
      typePills.className = 'type-pills';
      for (const t of ['song', 'album', 'station']) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = `btn btn-sm${searchType === t ? ' is-active' : ' btn-secondary'}`;
        btn.textContent = t.charAt(0).toUpperCase() + t.slice(1);
        btn.addEventListener('click', () => {
          searchType = t;
          for (const child of typePills.children) {
            child.classList.toggle('is-active', child === btn);
          }
        });
        typePills.appendChild(btn);
      }

      optionsRow.append(serviceSelect, typePills);

      const queryRow = document.createElement('div');
      queryRow.className = 'filter-row';

      const queryInput = document.createElement('input');
      queryInput.type = 'search';
      queryInput.className = 'text-input';
      queryInput.placeholder = 'Search artist, song, album, or station...';
      queryInput.required = true;

      const submitBtn = document.createElement('button');
      submitBtn.type = 'submit';
      submitBtn.className = 'btn btn-primary';
      submitBtn.textContent = 'Play';

      queryRow.append(queryInput, submitBtn);
      form.append(optionsRow, queryRow);

      form.addEventListener('submit', async (ev) => {
        ev.preventDefault();
        const query = queryInput.value.trim();
        if (!query) {
          return;
        }
        const room = ctx.getSelectedRoom();
        if (!room) {
          ctx.notify('Select a Sonos room first', 'error');
          return;
        }

        submitBtn.disabled = true;
        submitBtn.textContent = 'Searching...';
        try {
          await ctx.api.sonos.musicSearch(room, searchService, searchType, query);
          ctx.notify(`Playing "${query}" on ${searchService} in ${room}`, 'success');
          ctx.refreshAll();
        } catch (err) {
          ctx.notify(`Search failed: ${err.message}`, 'error');
        } finally {
          submitBtn.disabled = false;
          submitBtn.textContent = 'Play';
        }
      });

      bodyEl.appendChild(form);
    }

    function renderBody() {
      bodyEl.replaceChildren();
      if (activeTab === 'search') {
        filterRow.hidden = true;
        renderSearchForm();
        return;
      }

      filterRow.hidden = false;
      filterInput.placeholder = `Filter ${activeTab}...`;

      if (activeTab === 'favorites') {
        if (!loaded.favorites) {
          const loading = document.createElement('div');
          loading.className = 'empty-state';
          loading.textContent = 'Loading favorites...';
          bodyEl.appendChild(loading);
          return;
        }
        const pinnedFavorites = ctx.config.dashboard?.pinnedFavorites || [];
        let sortedFavorites = sortWithPinned(favorites, pinnedFavorites);
        const customOrder = ctx.getSonosFavoriteOrder?.() || [];
        if (customOrder.length > 0) {
          const orderIndex = new Map(customOrder.map((t, idx) => [t, idx]));
          sortedFavorites = sortedFavorites
            .map((entry, idx) => {
              const label = typeof entry.item === 'string' ? entry.item : entry.item?.title || '';
              return { entry, idx, rank: orderIndex.get(label) };
            })
            .sort((a, b) => {
              if (a.rank !== undefined && b.rank !== undefined) {
                return a.rank - b.rank;
              }
              if (a.rank !== undefined) {
                return -1;
              }
              if (b.rank !== undefined) {
                return 1;
              }
              return a.idx - b.idx;
            })
            .map((x) => x.entry);
        }
        currentFavoriteTitles = sortedFavorites.map(({ item }) =>
          typeof item === 'string' ? item : item?.title || 'Untitled'
        );
        renderTileGrid(
          sortedFavorites,
          'No Sonos favorites found.',
          async (title) => {
            const room = ctx.getSelectedRoom();
            if (!room) {
              ctx.notify('Select a Sonos room first', 'error');
              return;
            }
            try {
              await ctx.api.sonos.playFavorite(room, title);
              ctx.notify(`Playing favorite "${title}" in ${room}`, 'success');
              ctx.refreshAll();
            } catch (err) {
              ctx.notify(`Favorite error: ${err.message}`, 'error');
            }
          },
          { draggable: true }
        );
      } else if (activeTab === 'playlists') {
        if (!loaded.playlists) {
          const loading = document.createElement('div');
          loading.className = 'empty-state';
          loading.textContent = 'Loading playlists...';
          bodyEl.appendChild(loading);
          return;
        }
        renderTileGrid(playlists, 'No Sonos playlists found.', async (title) => {
          const room = ctx.getSelectedRoom();
          if (!room) {
            ctx.notify('Select a Sonos room first', 'error');
            return;
          }
          try {
            await ctx.api.sonos.playPlaylist(room, title);
            ctx.notify(`Playing playlist "${title}" in ${room}`, 'success');
            ctx.refreshAll();
          } catch (err) {
            ctx.notify(`Playlist error: ${err.message}`, 'error');
          }
        });
      } else if (activeTab === 'presets') {
        if (!loaded.presets) {
          const loading = document.createElement('div');
          loading.className = 'empty-state';
          loading.textContent = 'Loading presets...';
          bodyEl.appendChild(loading);
          return;
        }
        renderTileGrid(presets, 'No presets configured.', async (name) => {
          try {
            await ctx.api.sonos.applyPreset(name);
            ctx.notify(`Applied preset "${name}"`, 'success');
            ctx.refreshAll();
          } catch (err) {
            ctx.notify(`Preset error: ${err.message}`, 'error');
          }
        });
      }
    }

    function render() {
      updateRoomBadge();
      for (const [id, btn] of tabButtons.entries()) {
        btn.classList.toggle('is-active', id === activeTab);
      }
      renderBody();
    }

    const dragController = enableDragReorder(bodyEl, {
      itemSelector: '.media-tile[data-drag-id]',
      orientation: 'grid',
      getId: (el) => el.dataset.dragId,
      onReorder: (fromTitle, toTitle, placeAfter) => {
        ctx.reorderSonosFavorite?.(fromTitle, toTitle, placeAfter, currentFavoriteTitles);
      },
    });

    const onRoomChanged = () => updateRoomBadge();
    const onSonosOrderChanged = () => {
      if (activeTab === 'favorites') {
        renderBody();
      }
    };
    ctx.events.addEventListener('room-changed', onRoomChanged);
    ctx.events.addEventListener('sonos-order-changed', onSonosOrderChanged);

    render();
    ensureTabData();

    return {
      refresh() {
        return ensureTabData(true);
      },
      destroy() {
        destroyed = true;
        dragController.destroy();
        ctx.events.removeEventListener('room-changed', onRoomChanged);
        ctx.events.removeEventListener('sonos-order-changed', onSonosOrderChanged);
      },
    };
  },
};
