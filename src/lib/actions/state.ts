import type { SonosApiLike, SonosPlayer, SonosPlayerState } from '../../types/index.js';

function state(player: SonosPlayer): Promise<SonosPlayerState> {
  return Promise.resolve(player.state);
}

/** Registers the `state` Sonos action to return a player's current playback state. */
export default function register(api: SonosApiLike): void {
  api.registerAction('state', state);
}
