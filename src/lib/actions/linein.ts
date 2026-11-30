import type { SonosApiLike } from '../../types/index.js';

function linein(player: any, values: any[]): any {
  const sourcePlayerName = values[0];
  let lineinSourcePlayer = player;

  if (sourcePlayerName) {
    lineinSourcePlayer = player.system.getPlayer(decodeURIComponent(sourcePlayerName));
  }

  if (!lineinSourcePlayer) {
    return Promise.reject(new Error(`Could not find player ${sourcePlayerName}`));
  }

  const uri = `x-rincon-stream:${lineinSourcePlayer.uuid}`;

  return player.coordinator.setAVTransport(uri).then(() => player.coordinator.play());
}

export default function register(api: SonosApiLike): void {
  api.registerAction('linein', linein);
}
