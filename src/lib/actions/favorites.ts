import type { SonosApiLike, SonosFavoriteOrPlaylist, SonosPlayer } from '../../types/index.js';

function favorites(player: SonosPlayer, values: unknown[]): Promise<SonosFavoriteOrPlaylist[] | string[]> {
  return player.system.getFavorites().then((items) => {
    if (values[0] === 'detailed') {
      return items;
    }

    return items.map((i) => i.title);
  });
}

/** Registers the `favorites` and `favourites` Sonos actions to list available Sonos favorites. */
export default function register(api: SonosApiLike): void {
  api.registerAction('favorites', favorites);
  api.registerAction('favourites', favorites);
}
