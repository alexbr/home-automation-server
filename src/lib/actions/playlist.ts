import type { SonosApiLike, SonosPlayer } from '../../types/index.js';

function playlist(player: SonosPlayer, values: unknown[]): Promise<unknown> {
  const playlistName = decodeURIComponent(String(values[0]));
  return player.coordinator
    .replaceWithPlaylist(playlistName)
    .then(() => player.coordinator.play());
}

/** Registers the `playlist` Sonos action to replace the queue with a named Sonos playlist and play it. */
export default function register(api: SonosApiLike): void {
  api.registerAction('playlist', playlist);
}
