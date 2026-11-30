import type { SonosApiLike, SonosPlayer } from '../../types/index.js';

function services(player: SonosPlayer, values: unknown[]): Promise<unknown> {
  if (values[0] === 'all') {
    return Promise.resolve(player.system.availableServices);
  }

  return Promise.resolve();
}

/** Registers the `services` Sonos action to list configured music services on the Sonos system. */
export default function register(api: SonosApiLike): void {
  api.registerAction('services', services);
}
