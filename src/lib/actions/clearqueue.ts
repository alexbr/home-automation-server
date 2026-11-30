import type { SonosApiLike } from '../../types/index.js';

function clearqueue(player: any): any {
  return player.coordinator.clearQueue();
}

export default function register(api: SonosApiLike): void {
  api.registerAction('clearqueue', clearqueue);
}
