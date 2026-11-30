import type { SonosApiLike } from '../../types/index.js';

function reindex(player: any): any {
  return player.system.refreshShareIndex();
}

export default function register(api: SonosApiLike): void {
  api.registerAction('reindex', reindex);
}
