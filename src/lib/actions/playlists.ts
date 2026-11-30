import type { SonosApiLike, SonosFavoriteOrPlaylist, SonosPlayer } from '../../types/index.js';

function playlists(player: SonosPlayer, values: unknown[]): Promise<SonosFavoriteOrPlaylist[] | string[]> {
  return player.system.getPlaylists().then((items) => {
    if (values[0] === 'detailed') {
      return items;
    }

    return items.map((i) => i.title);
  });
}

/** Registers the `playlists` Sonos action to list saved Sonos playlists. */
export default function register(api: SonosApiLike): void {
  api.registerAction('playlists', playlists);
}
