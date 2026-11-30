import type { SonosApiLike, SonosPlayer } from '../../types/index.js';

function favorite(player: SonosPlayer, values: unknown[]): Promise<unknown> {
  return player.coordinator
    .replaceWithFavorite(decodeURIComponent(String(values[0])))
    .then(() => player.coordinator.play());
}

/** Registers the `favorite` and `favourite` Sonos actions to start a named Sonos favorite. */
export default function register(api: SonosApiLike): void {
  api.registerAction('favorite', favorite);
  api.registerAction('favourite', favorite);
}
