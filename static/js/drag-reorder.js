/**
 * Reorders an ID array by moving `fromId` before or after `toId`,
 * seeding any missing `visibleIds` in display order so custom order stays complete.
 */
export function reorderIdList(currentOrder, visibleIds, fromId, toId, placeAfter) {
  if (!fromId || !toId || fromId === toId) {
    return Array.isArray(currentOrder) ? [...currentOrder] : [];
  }

  const merged = [];
  const seen = new Set();
  for (const id of currentOrder || []) {
    if (typeof id === 'string' && id && !seen.has(id)) {
      seen.add(id);
      merged.push(id);
    }
  }
  for (const id of visibleIds || []) {
    if (typeof id === 'string' && id && !seen.has(id)) {
      seen.add(id);
      merged.push(id);
    }
  }

  const fromIdx = merged.indexOf(fromId);
  if (fromIdx === -1) {
    return merged;
  }
  merged.splice(fromIdx, 1);

  const toIdx = merged.indexOf(toId);
  if (toIdx === -1) {
    merged.push(fromId);
    return merged;
  }

  const insertIdx = placeAfter ? toIdx + 1 : toIdx;
  merged.splice(insertIdx, 0, fromId);
  return merged;
}

const EXPLICIT_HANDLE_SELECTOR = '.drag-handle, .widget-drag-handle';
const DEFAULT_IGNORE_SELECTOR =
  'input, select, textarea, .volume-slider, .ha-pin-btn, .ha-tab-btn';

/**
 * Attaches mouse + touch drag-to-reorder behavior to `container` using Pointer Events.
 * Returns a `destroy()` cleanup function.
 */
export function enableDragReorder(container, options) {
  const {
    itemSelector,
    handleSelector = null,
    orientation = 'vertical',
    getId,
    onReorder,
    touchLongPressMs = 260,
    ignoreSelector = DEFAULT_IGNORE_SELECTOR,
  } = options;

  let active = null;
  let suppressTimer = null;

  function suppressNextClick() {
    if (suppressTimer) {
      clearTimeout(suppressTimer);
    }
    const handler = (evt) => {
      evt.preventDefault();
      evt.stopPropagation();
    };
    container.addEventListener('click', handler, true);
    suppressTimer = setTimeout(() => {
      container.removeEventListener('click', handler, true);
      suppressTimer = null;
    }, 120);
  }

  function clearDropIndicators() {
    for (const el of container.querySelectorAll(
      '.is-drop-before, .is-drop-after, .is-drop-grid-before, .is-drop-grid-after'
    )) {
      el.classList.remove(
        'is-drop-before',
        'is-drop-after',
        'is-drop-grid-before',
        'is-drop-grid-after'
      );
    }
  }

  function startDragging(state) {
    if (state.dragging) {
      return;
    }
    state.dragging = true;
    const rect = state.item.getBoundingClientRect();
    state.offsetX = state.lastX - rect.left;
    state.offsetY = state.lastY - rect.top;

    const ghost = state.item.cloneNode(true);
    ghost.classList.add('drag-ghost');
    ghost.classList.remove('is-dragging');
    ghost.style.width = `${rect.width}px`;
    ghost.style.height = `${rect.height}px`;
    ghost.style.left = `${rect.left}px`;
    ghost.style.top = `${rect.top}px`;
    document.body.appendChild(ghost);
    state.ghost = ghost;

    state.item.classList.add('is-dragging');
    document.body.classList.add('is-drag-active');
  }

  function updateGhostAndTarget(state, clientX, clientY) {
    state.lastX = clientX;
    state.lastY = clientY;
    if (!state.dragging || !state.ghost) {
      return;
    }

    state.ghost.style.left = `${clientX - state.offsetX}px`;
    state.ghost.style.top = `${clientY - state.offsetY}px`;

    let candidate = null;
    const elements =
      typeof document.elementsFromPoint === 'function'
        ? document.elementsFromPoint(clientX, clientY)
        : [document.elementFromPoint(clientX, clientY)];

    for (const node of elements) {
      if (!node || state.ghost.contains(node) || node === state.ghost) {
        continue;
      }
      const matched = node.closest ? node.closest(itemSelector) : null;
      if (matched && container.contains(matched) && matched !== state.item) {
        candidate = matched;
        break;
      }
    }

    clearDropIndicators();
    state.dropTarget = candidate;

    if (candidate) {
      const rect = candidate.getBoundingClientRect();
      const placeAfter =
        orientation === 'grid'
          ? clientX > rect.left + rect.width / 2
          : clientY > rect.top + rect.height / 2;
      state.placeAfter = placeAfter;
      if (orientation === 'grid') {
        candidate.classList.add(placeAfter ? 'is-drop-grid-after' : 'is-drop-grid-before');
      } else {
        candidate.classList.add(placeAfter ? 'is-drop-after' : 'is-drop-before');
      }
    }
  }

  function cleanupActive(commitDrop) {
    if (!active) {
      return;
    }
    const state = active;
    active = null;

    if (state.holdTimer) {
      clearTimeout(state.holdTimer);
      state.holdTimer = null;
    }

    window.removeEventListener('pointermove', onPointerMove);
    window.removeEventListener('pointerup', onPointerUp);
    window.removeEventListener('pointercancel', onPointerCancel);

    const wasDragging = state.dragging;
    const fromId = state.fromId;
    const targetId = state.dropTarget ? getId(state.dropTarget) : null;
    const placeAfter = state.placeAfter;

    clearDropIndicators();
    state.item.classList.remove('is-dragging');
    document.body.classList.remove('is-drag-active');
    if (state.ghost) {
      state.ghost.remove();
      state.ghost = null;
    }

    if (wasDragging) {
      suppressNextClick();
      if (commitDrop && targetId && targetId !== fromId) {
        onReorder(fromId, targetId, placeAfter);
      }
    }
  }

  function onPointerMove(evt) {
    if (!active || evt.pointerId !== active.pointerId) {
      return;
    }

    const dx = evt.clientX - active.startX;
    const dy = evt.clientY - active.startY;
    const dist = Math.hypot(dx, dy);

    active.lastX = evt.clientX;
    active.lastY = evt.clientY;

    if (!active.dragging) {
      if (active.isTouch && !active.fromGrip) {
        if (dist > 8) {
          cleanupActive(false);
        }
        return;
      }
      const threshold = active.isTouch ? 4 : 6;
      if (dist >= threshold) {
        startDragging(active);
      } else {
        return;
      }
    }

    evt.preventDefault();
    updateGhostAndTarget(active, evt.clientX, evt.clientY);
  }

  function onPointerUp(evt) {
    if (!active || evt.pointerId !== active.pointerId) {
      return;
    }
    cleanupActive(true);
  }

  function onPointerCancel(evt) {
    if (!active || evt.pointerId !== active.pointerId) {
      return;
    }
    cleanupActive(false);
  }

  function onPointerDown(evt) {
    if (evt.pointerType === 'mouse' && evt.button !== 0) {
      return;
    }
    if (active) {
      cleanupActive(false);
    }

    const target = evt.target;
    if (!target || typeof target.closest !== 'function') {
      return;
    }

    const item = target.closest(itemSelector);
    if (!item || !container.contains(item)) {
      return;
    }

    const fromGrip = Boolean(target.closest(EXPLICIT_HANDLE_SELECTOR));
    if (!fromGrip && ignoreSelector && target.closest(ignoreSelector)) {
      return;
    }

    if (handleSelector && !fromGrip) {
      const handle = target.closest(handleSelector);
      if (!handle || !item.contains(handle)) {
        return;
      }
    }

    const fromId = getId(item);
    if (!fromId) {
      return;
    }

    const isTouch = evt.pointerType === 'touch' || evt.pointerType === 'pen';
    active = {
      pointerId: evt.pointerId,
      item,
      fromId,
      isTouch,
      fromGrip,
      startX: evt.clientX,
      startY: evt.clientY,
      lastX: evt.clientX,
      lastY: evt.clientY,
      offsetX: 0,
      offsetY: 0,
      dragging: false,
      dropTarget: null,
      placeAfter: false,
      ghost: null,
      holdTimer: null,
    };

    if (isTouch && !fromGrip) {
      const currentState = active;
      active.holdTimer = setTimeout(() => {
        if (active === currentState && !currentState.dragging) {
          startDragging(currentState);
          updateGhostAndTarget(currentState, currentState.lastX, currentState.lastY);
        }
      }, touchLongPressMs);
    }

    window.addEventListener('pointermove', onPointerMove, { passive: false });
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('pointercancel', onPointerCancel);
  }

  function onContextMenu(evt) {
    if (active && active.dragging) {
      evt.preventDefault();
    }
  }

  container.addEventListener('pointerdown', onPointerDown);
  container.addEventListener('contextmenu', onContextMenu);

  return {
    destroy() {
      cleanupActive(false);
      if (suppressTimer) {
        clearTimeout(suppressTimer);
        suppressTimer = null;
      }
      container.removeEventListener('pointerdown', onPointerDown);
      container.removeEventListener('contextmenu', onContextMenu);
    },
  };
}
