import type { SonosApiLike, SonosPlayer } from '../../types/index.js';

function sleep(player: SonosPlayer, values: unknown[]): Promise<unknown> {
  let timestamp: string | number = 0;

  if (/^\d+$/.test(String(values[0]))) {
    timestamp = String(values[0]);
  } else if (String(values[0]).toLowerCase() !== 'off') {
    return Promise.resolve();
  }

  return player.coordinator.sleep(timestamp);
}

/** Registers the `sleep` Sonos action to configure or cancel a player's sleep timer. */
export default function register(api: SonosApiLike): void {
  api.registerAction('sleep', sleep);
}
