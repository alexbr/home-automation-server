import type { SonosApiLike } from '../../types/index.js';

function playlist(player: any, values: any[]): any {
  const playlistName = decodeURIComponent(values[0]);
  return player.coordinator
    .replaceWithPlaylist(playlistName)
    .then(() => player.coordinator.play());
}

export default function register(api: SonosApiLike): void {
  api.registerAction('playlist', playlist);
}
