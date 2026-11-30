import type { SonosApiLike, SonosPlayer } from '../../types/index.js';

function mute(player: SonosPlayer): Promise<unknown> {
  return player.mute();
}

function groupMute(player: SonosPlayer): Promise<unknown> {
  return player.coordinator.muteGroup();
}

function unmute(player: SonosPlayer): Promise<unknown> {
  return player.unMute();
}

function groupUnmute(player: SonosPlayer): Promise<unknown> {
  return player.coordinator.unMuteGroup();
}

function toggleMute(player: SonosPlayer): Promise<unknown> {
  if (player.state.mute) {
    return player.unMute();
  }

  return player.mute();
}

/** Registers the `mute`, `unmute`, `togglemute`, `groupmute`, `groupunmute`, `mutegroup`, and `unmutegroup` Sonos actions. */
export default function register(api: SonosApiLike): void {
  api.registerAction('mute', mute);
  api.registerAction('unmute', unmute);
  api.registerAction('groupmute', groupMute);
  api.registerAction('groupunmute', groupUnmute);
  api.registerAction('mutegroup', groupMute);
  api.registerAction('unmutegroup', groupUnmute);
  api.registerAction('togglemute', toggleMute);
}
