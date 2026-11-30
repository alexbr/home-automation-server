import type { SonosApiLike } from '../../types/index.js';

function favorites(player: any, values: any[]): any {
  return player.system.getFavorites().then((items: any[]) => {
    if (values[0] === 'detailed') {
      return items;
    }

    return items.map((i) => i.title);
  });
}

export default function register(api: SonosApiLike): void {
  api.registerAction('favorites', favorites);
  api.registerAction('favourites', favorites);
}
