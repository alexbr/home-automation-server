import type { SonosApiLike } from '../../types/index.js';

function repeat(player: any, values: any[]): any {
  let mode = values[0];

  if (mode === 'on') {
    mode = 'all';
  } else if (mode === 'off') {
    mode = 'none';
  }

  return player.coordinator.repeat(mode);
}

function shuffle(player: any, values: any[]): any {
  return player.coordinator.shuffle(values[0] === 'on');
}

function crossfade(player: any, values: any[]): any {
  return player.coordinator.crossfade(values[0] === 'on');
}

export default function register(api: SonosApiLike): void {
  api.registerAction('repeat', repeat);
  api.registerAction('shuffle', shuffle);
  api.registerAction('crossfade', crossfade);
}
