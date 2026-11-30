import type { SonosApiLike } from '../../types/index.js';

function mute(player: any): any {
  return player.mute();
}

function groupMute(player: any): any {
  return player.coordinator.muteGroup();
}

function unmute(player: any): any {
  return player.unMute();
}

function groupUnmute(player: any): any {
  return player.coordinator.unMuteGroup();
}

function toggleMute(player: any): any {
  if (player.state.mute) {
    return player.unMute();
  }

  return player.mute();
}

export default function register(api: SonosApiLike): void {
  api.registerAction('mute', mute);
  api.registerAction('unmute', unmute);
  api.registerAction('groupmute', groupMute);
  api.registerAction('groupunmute', groupUnmute);
  api.registerAction('mutegroup', groupMute);
  api.registerAction('unmutegroup', groupUnmute);
  api.registerAction('togglemute', toggleMute);
}
