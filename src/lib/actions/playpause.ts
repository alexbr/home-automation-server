import type { SonosApiLike } from '../../types/index.js';

function playpause(player: any): any {
  if (player.coordinator.state.playbackState === 'PLAYING') {
    return player.coordinator.pause();
  }

  return player.coordinator.play();
}

function play(player: any): any {
  return player.coordinator.play();
}

function pause(player: any): any {
  return player.coordinator.pause();
}

export default function register(api: SonosApiLike): void {
  api.registerAction('playpause', playpause);
  api.registerAction('play', play);
  api.registerAction('pause', pause);
}
