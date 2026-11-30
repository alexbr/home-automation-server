import type { SonosApiLike } from '../../types/index.js';

function volume(player: any, values: any[]): any {
  const level = values[0];
  return player.setVolume(level);
}

function groupVolume(player: any, values: any[]): any {
  return player.coordinator.setGroupVolume(values[0]);
}

export default function register(api: SonosApiLike): void {
  api.registerAction('volume', volume);
  api.registerAction('groupvolume', groupVolume);
}
