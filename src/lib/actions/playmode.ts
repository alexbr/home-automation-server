import type { SonosApiLike, SonosPlayer } from '../../types/index.js';

function repeat(player: SonosPlayer, values: unknown[]): Promise<unknown> {
  let mode = String(values[0]);

  if (mode === 'on') {
    mode = 'all';
  } else if (mode === 'off') {
    mode = 'none';
  }

  return player.coordinator.repeat(mode);
}

function shuffle(player: SonosPlayer, values: unknown[]): Promise<unknown> {
  return player.coordinator.shuffle(values[0] === 'on');
}

function crossfade(player: SonosPlayer, values: unknown[]): Promise<unknown> {
  return player.coordinator.crossfade(values[0] === 'on');
}

/** Registers the `repeat`, `shuffle`, and `crossfade` Sonos playback mode actions. */
export default function register(api: SonosApiLike): void {
  api.registerAction('repeat', repeat);
  api.registerAction('shuffle', shuffle);
  api.registerAction('crossfade', crossfade);
}
