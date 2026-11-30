import type { SonosApiLike, SonosPlayer } from '../../types/index.js';

function playpause(player: SonosPlayer): Promise<unknown> {
  if (player.coordinator.state.playbackState === 'PLAYING') {
    return player.coordinator.pause();
  }

  return player.coordinator.play();
}

function play(player: SonosPlayer): Promise<unknown> {
  return player.coordinator.play();
}

function pause(player: SonosPlayer): Promise<unknown> {
  return player.coordinator.pause();
}

/** Registers the `playpause`, `play`, and `pause` Sonos transport control actions. */
export default function register(api: SonosApiLike): void {
  api.registerAction('playpause', playpause);
  api.registerAction('play', play);
  api.registerAction('pause', pause);
}
