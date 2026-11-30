import type { SonosApiLike, SonosPlayer } from '../../types/index.js';

function clearqueue(player: SonosPlayer): Promise<unknown> {
  return player.coordinator.clearQueue();
}

/** Registers the `clearqueue` Sonos action to empty a player's playback queue. */
export default function register(api: SonosApiLike): void {
  api.registerAction('clearqueue', clearqueue);
}
