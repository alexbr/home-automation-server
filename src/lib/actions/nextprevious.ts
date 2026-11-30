import type { SonosApiLike, SonosPlayer } from '../../types/index.js';

function next(player: SonosPlayer): Promise<unknown> {
  return player.coordinator.nextTrack();
}

function previous(player: SonosPlayer): Promise<unknown> {
  return player.coordinator.previousTrack();
}

/** Registers the `next` and `previous` Sonos track navigation actions. */
export default function register(api: SonosApiLike): void {
  api.registerAction('next', next);
  api.registerAction('previous', previous);
}
