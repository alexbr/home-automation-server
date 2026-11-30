import type { SonosApiLike } from '../../types/index.js';

function favorite(player: any, values: any[]): any {
  return player.coordinator
    .replaceWithFavorite(decodeURIComponent(values[0]))
    .then(() => player.coordinator.play());
}

export default function register(api: SonosApiLike): void {
  api.registerAction('favorite', favorite);
  api.registerAction('favourite', favorite);
}
