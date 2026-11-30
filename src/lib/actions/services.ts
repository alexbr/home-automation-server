import type { SonosApiLike } from '../../types/index.js';

function services(player: any, values: any[]): Promise<any> {
  if (values[0] === 'all') {
    return Promise.resolve(player.system.availableServices);
  }

  return Promise.resolve();
}

export default function register(api: SonosApiLike): void {
  api.registerAction('services', services);
}
