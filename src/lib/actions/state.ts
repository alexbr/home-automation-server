import type { SonosApiLike } from '../../types/index.js';

function state(player: any): Promise<any> {
  return Promise.resolve(player.state);
}

export default function register(api: SonosApiLike): void {
  api.registerAction('state', state);
}
