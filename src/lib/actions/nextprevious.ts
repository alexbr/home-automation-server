import type { SonosApiLike } from '../../types/index.js';

function next(player: any): any {
  return player.coordinator.nextTrack();
}

function previous(player: any): any {
  return player.coordinator.previousTrack();
}

export default function register(api: SonosApiLike): void {
  api.registerAction('next', next);
  api.registerAction('previous', previous);
}
