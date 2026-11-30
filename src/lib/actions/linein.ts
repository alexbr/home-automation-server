import type { SonosApiLike, SonosPlayer } from '../../types/index.js';

function linein(player: SonosPlayer, values: unknown[]): Promise<unknown> {
  const sourcePlayerName = values[0] ? String(values[0]) : undefined;
  let lineinSourcePlayer: SonosPlayer | undefined = player;

  if (sourcePlayerName) {
    lineinSourcePlayer = player.system.getPlayer(decodeURIComponent(sourcePlayerName));
  }

  if (!lineinSourcePlayer) {
    return Promise.reject(new Error(`Could not find player ${sourcePlayerName}`));
  }

  const uri = `x-rincon-stream:${lineinSourcePlayer.uuid}`;

  return player.coordinator.setAVTransport(uri).then(() => player.coordinator.play());
}

/** Registers the `linein` Sonos action to switch a player to a line-in audio source. */
export default function register(api: SonosApiLike): void {
  api.registerAction('linein', linein);
}
