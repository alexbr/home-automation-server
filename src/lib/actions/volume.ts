import type { SonosApiLike, SonosPlayer } from '../../types/index.js';

function volume(player: SonosPlayer, values: unknown[]): Promise<unknown> {
  return player.setVolume(String(values[0]));
}

function groupVolume(player: SonosPlayer, values: unknown[]): Promise<unknown> {
  return player.coordinator.setGroupVolume(String(values[0]));
}

/** Registers the `volume` and `groupvolume` Sonos volume control actions. */
export default function register(api: SonosApiLike): void {
  api.registerAction('volume', volume);
  api.registerAction('groupvolume', groupVolume);
}
