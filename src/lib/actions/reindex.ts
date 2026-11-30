import type { SonosApiLike, SonosPlayer } from '../../types/index.js';

function reindex(player: SonosPlayer): Promise<unknown> {
  return player.system.refreshShareIndex();
}

/** Registers the `reindex` Sonos action to trigger a local music library index refresh. */
export default function register(api: SonosApiLike): void {
  api.registerAction('reindex', reindex);
}
