import type { SonosApiLike } from '../../types/index.js';

function sleep(player: any, values: any[]): Promise<any> {
  let timestamp: string | number = 0;

  if (/^\d+$/.test(String(values[0]))) {
    timestamp = values[0];
  } else if (String(values[0]).toLowerCase() !== 'off') {
    return Promise.resolve();
  }

  return player.coordinator.sleep(timestamp);
}

export default function register(api: SonosApiLike): void {
  api.registerAction('sleep', sleep);
}
